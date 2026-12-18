import { type DbClient, and, db as defaultDb, eq } from '@op/db/client';
import { processPseudonyms } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';
import { randomInt } from 'node:crypto';

import { CommonError, NotFoundError, ValidationError } from '../../utils';
import { assertInstanceProfileAccess } from '../access';
import { invalidateDecisionInstance } from './decisionCache';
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

  const [pseudonym, canRead] = await Promise.all([
    db.query.processPseudonyms.findFirst({
      where: {
        profileId: instance.profileId,
        authUserId: user.id,
        isAnonymous: true,
      },
      columns: { number: true },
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

  return {
    visibility: pseudonym
      ? { isAnonymous: true, participantNumber: pseudonym.number }
      : NOT_ANONYMOUS,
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
}): Promise<void> => {
  if (
    !user.is_anonymous ||
    !instance.profileId ||
    !allowsAnonymousParticipation(instance.instanceData)
  ) {
    return;
  }
  await assignPseudonym({
    db,
    profileId: instance.profileId,
    authUserId: user.id,
  });
  await invalidateDecisionInstance(instance.id);
};

const pairFilter = (profileId: string, authUserId: string) =>
  and(
    eq(processPseudonyms.profileId, profileId),
    eq(processPseudonyms.authUserId, authUserId),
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
    const [existing] = await db
      .update(processPseudonyms)
      .set({ isAnonymous: true })
      .where(pairFilter(profileId, authUserId))
      .returning({ number: processPseudonyms.number });
    if (existing) {
      return { isAnonymous: true, participantNumber: existing.number };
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
    .where(pairFilter(profileId, authUserId));
  return { isAnonymous: false, participantNumber: null };
};
