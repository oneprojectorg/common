import {
  type DbClient,
  and,
  db as defaultDb,
  eq,
  isNull,
  sql,
} from '@op/db/client';
import { processPseudonyms } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';
import { randomInt } from 'node:crypto';

import { CommonError, NotFoundError, ValidationError } from '../../utils';
import { assertInstanceProfileAccess } from '../access';
import { invalidateDecisionInstance } from './decisionCache';
import { getScopePseudonymsByAuthUser } from './pseudonymLookup';
import { allowsAnonymousParticipation } from './utils/instance';

export interface SetProcessVisibilityInput {
  processInstanceId: string;
  isAnonymous: boolean;
}

export interface ProcessVisibility {
  isAnonymous: boolean;
  participantNumber: number | null;
}

export const PARTICIPANT_NUMBER_MIN = 100;
export const PARTICIPANT_NUMBER_MAX = 99_999;
const MAX_NUMBER_ATTEMPTS = 10;

const findVisibilityInstance = async (
  db: DbClient,
  processInstanceId: string,
) => {
  const instance = await db.query.processInstances.findFirst({
    where: { id: processInstanceId },
    columns: {
      id: true,
      profileId: true,
      ownerProfileId: true,
      instanceData: true,
      processId: true,
      currentStateId: true,
    },
  });
  if (!instance?.profileId) {
    throw new NotFoundError('Decision instance', processInstanceId);
  }
  return { ...instance, profileId: instance.profileId };
};

const NOT_ANONYMOUS: ProcessVisibility = {
  isAnonymous: false,
  participantNumber: null,
};

export const getProcessVisibility = async ({
  processInstanceId,
  user,
  db = defaultDb,
}: {
  processInstanceId: string;
  user: User;
  db?: DbClient;
}): Promise<{ visibility: ProcessVisibility; canRead: boolean }> => {
  const instance = await db.query.processInstances.findFirst({
    where: { id: processInstanceId },
    columns: {
      id: true,
      profileId: true,
      ownerProfileId: true,
      processId: true,
      currentStateId: true,
    },
  });
  if (!instance?.profileId) {
    return { visibility: NOT_ANONYMOUS, canRead: false };
  }

  const [pseudonyms, canRead] = await Promise.all([
    getScopePseudonymsByAuthUser({
      scopeProfileId: instance.profileId,
      authUserIds: [user.id],
      db,
    }),
    assertInstanceProfileAccess({
      user,
      instance,
      profilePermissions: { decisions: permission.READ },
      orgFallbackPermissions: { decisions: permission.READ },
    }).then(
      () => true,
      () => false,
    ),
  ]);

  const participantNumber = pseudonyms.get(user.id);
  return {
    visibility:
      participantNumber === undefined
        ? NOT_ANONYMOUS
        : { isAnonymous: true, participantNumber },
    canRead,
  };
};

export const setProcessVisibility = async ({
  input,
  user,
  db = defaultDb,
}: {
  input: SetProcessVisibilityInput;
  user: User;
  db?: DbClient;
}): Promise<ProcessVisibility> => {
  const { processInstanceId, isAnonymous } = input;

  if (!isAnonymous && user.is_anonymous) {
    throw new ValidationError('Claim the account before showing a name');
  }

  const instance = await findVisibilityInstance(db, processInstanceId);
  const profileId = instance.profileId;

  await assertInstanceProfileAccess({
    user,
    instance,
    profilePermissions: { decisions: permission.READ },
    orgFallbackPermissions: { decisions: permission.READ },
  });

  if (isAnonymous && !allowsAnonymousParticipation(instance.instanceData)) {
    throw new ValidationError(
      'This process does not allow anonymous participation',
    );
  }

  const visibility = isAnonymous
    ? await assignPseudonym({ db, profileId, authUserId: user.id })
    : await showName({ db, profileId, authUserId: user.id });

  await invalidateDecisionInstance(processInstanceId);

  return visibility;
};

export const ensureVisitorPseudonym = async ({
  instance,
  user,
  db = defaultDb,
}: {
  instance: { id: string; profileId: string | null; instanceData: unknown };
  user: Pick<User, 'id' | 'is_anonymous'>;
  db?: DbClient;
}): Promise<boolean> => {
  if (
    !user.is_anonymous ||
    !instance.profileId ||
    !allowsAnonymousParticipation(instance.instanceData)
  ) {
    return false;
  }
  await assignPseudonym({
    db,
    profileId: instance.profileId,
    authUserId: user.id,
  });
  return true;
};

const currentPairFilter = (profileId: string, authUserId: string) =>
  and(
    eq(processPseudonyms.profileId, profileId),
    eq(processPseudonyms.authUserId, authUserId),
    isNull(processPseudonyms.retiredAt),
  );

const assignPseudonym = async ({
  db,
  profileId,
  authUserId,
}: {
  db: DbClient;
  profileId: string;
  authUserId: string;
}): Promise<ProcessVisibility> => {
  for (let attempt = 0; attempt < MAX_NUMBER_ATTEMPTS; attempt++) {
    const current = await db.query.processPseudonyms.findFirst({
      where: { profileId, authUserId, retiredAt: { isNull: true } },
      columns: { id: true, number: true, isAnonymous: true },
    });
    if (current?.isAnonymous) {
      return { isAnonymous: true, participantNumber: current.number };
    }
    if (current) {
      await db
        .update(processPseudonyms)
        .set({ retiredAt: sql`now()` })
        .where(
          and(
            eq(processPseudonyms.id, current.id),
            isNull(processPseudonyms.retiredAt),
          ),
        );
    }

    const [inserted] = await db
      .insert(processPseudonyms)
      .values({
        profileId,
        authUserId,
        number: randomInt(PARTICIPANT_NUMBER_MIN, PARTICIPANT_NUMBER_MAX + 1),
        isAnonymous: true,
      })
      .onConflictDoNothing()
      .returning({ number: processPseudonyms.number });
    if (inserted) {
      return { isAnonymous: true, participantNumber: inserted.number };
    }
  }

  throw new CommonError('Could not assign a participant number');
};

const showName = async ({
  db,
  profileId,
  authUserId,
}: {
  db: DbClient;
  profileId: string;
  authUserId: string;
}): Promise<ProcessVisibility> => {
  await db
    .update(processPseudonyms)
    .set({ isAnonymous: false })
    .where(currentPairFilter(profileId, authUserId));
  return { isAnonymous: false, participantNumber: null };
};
