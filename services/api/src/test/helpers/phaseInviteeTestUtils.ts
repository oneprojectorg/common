import { cache } from '@op/cache';
import { profileUserCacheKey } from '@op/common';
import { type PhaseRulesPreset, getPresetRules } from '@op/common/client';
import { TestProfileUserDataManager } from '@op/common/testing';
import { and, db, eq, isNull } from '@op/db/client';
import { profileInvites } from '@op/db/schema';

import { createAuthenticatedCaller } from '../supabase-utils';
import { type OnTestFinished, setupPhase } from './phaseTestUtils';

/** A draft decision with one phase of the given kind, and accounts to invite to it. */
export async function setupInviteePhase(
  task: { id: string },
  onTestFinished: OnTestFinished,
  preset: PhaseRulesPreset = 'voting',
) {
  const setup = await setupPhase(task, onTestFinished);
  await setup.adminCaller.decision.updatePhase({
    phaseId: setup.phase.id,
    data: { rules: getPresetRules(preset) },
  });

  const { decisionProfileId } = setup;

  const addPhase = async (
    preset: PhaseRulesPreset = 'submissions',
    sortOrder = 1,
  ) => {
    const created = await setup.adminCaller.decision.createPhase({
      instanceId: setup.phase.processInstanceId,
      name: preset,
      sortOrder,
      data: { rules: getPresetRules(preset) },
    });
    setup.trackProfileForCleanup(created.profileId);
    return created;
  };

  const accounts = new TestProfileUserDataManager(task.id, onTestFinished);
  const createAccount = async () => {
    const account = await accounts.createStandaloneUser();
    // Inviting to a phase can create a decision invite and an allowList row.
    accounts.trackProfileInvite(account.email, decisionProfileId);
    return account;
  };

  /** An email with no account, and the sign-up that gives it one. */
  const createNewcomer = () => {
    const email = accounts.reserveEmail();
    accounts.trackProfileInvite(email, decisionProfileId);
    return {
      email,
      signUp: () => accounts.createStandaloneUser(undefined, email),
    };
  };

  /** The invite list of a phase, without its participants. */
  const listInvited = async (phaseId: string) =>
    (await listAllPhasePeople(setup.adminCaller, { phaseId })).filter(
      ({ source }) => source === 'invited',
    );

  return { ...setup, addPhase, createAccount, createNewcomer, listInvited };
}

type InviteeSetup = Awaited<ReturnType<typeof setupInviteePhase>>;

type Caller = Awaited<ReturnType<typeof createAuthenticatedCaller>>;
type ListInput = Parameters<Caller['decision']['listPhaseInvitees']>[0];

type Person = Awaited<
  ReturnType<Caller['decision']['listPhaseInvitees']>
>['items'][number];

/** Everyone a phase lists, read a few at a time so every caller pages. */
export const listAllPhasePeople = async (
  caller: Caller,
  input: Omit<ListInput, 'cursor'>,
) => {
  const people: Person[] = [];
  let cursor: string | null = null;
  // Bounded: a cursor that never ends fails here, not at the timeout.
  for (let page = 0; page < 200; page += 1) {
    const { items, next } = await caller.decision.listPhaseInvitees({
      limit: 3,
      ...input,
      cursor,
    });
    people.push(...items);
    if (next === null) {
      return people;
    }
    cursor = next;
  }
  throw new Error('The list of the phase did not end');
};

/** A person with an account who is on the list of the phase and joined the decision. */
export const createJoinedInvitee = async ({
  phase,
  adminCaller,
  decisionProfileId,
  createAccount,
}: InviteeSetup) => {
  const account = await createAccount();
  await adminCaller.decision.addPhaseInvitee({
    phaseId: phase.id,
    email: account.email,
  });
  // A live decision invites the person only now; a draft already has.
  await adminCaller.decision.sendPhaseInvites({ phaseId: phase.id });
  const caller = await joinDecision({
    decisionProfileId,
    email: account.email,
  });
  return { ...account, caller };
};

/** A person who joined the decision read-only and is on no list of it. */
export const createJoinedOffList = async (setup: InviteeSetup) => {
  const person = await createJoinedInvitee(setup);
  await setup.adminCaller.decision.removePhaseInvitee({
    phaseId: setup.phase.id,
    email: person.email,
  });
  return person;
};

export const loadMemberGrants = async ({
  profileId,
  authUserId,
}: {
  profileId: string;
  authUserId: string;
}) => {
  const members = await db.query.profileUsers.findMany({
    where: { profileId, authUserId },
    with: {
      roles: true,
      zonePermissions: { with: { accessZone: { columns: { name: true } } } },
    },
  });

  return members.map((member) => ({
    profileUserId: member.id,
    roleCount: member.roles.length,
    permissions: Object.fromEntries(
      member.zonePermissions.map((row) => [
        row.accessZone.name,
        row.permission,
      ]),
    ),
  }));
};

/** Every row that says who is on the phase and who is invited to the decision. */
export const loadInviteeRows = async ({
  phaseProfileId,
  decisionProfileId,
}: {
  phaseProfileId: string;
  decisionProfileId: string;
}) => {
  const [members, invites] = await Promise.all([
    db.query.profileUsers.findMany({
      where: { profileId: phaseProfileId },
      with: {
        roles: { orderBy: { accessRoleId: 'asc' } },
        zonePermissions: { orderBy: { accessZoneId: 'asc' } },
      },
      orderBy: { id: 'asc' },
    }),
    db.query.profileInvites.findMany({
      where: { profileId: { in: [phaseProfileId, decisionProfileId] } },
      orderBy: { id: 'asc' },
    }),
  ]);

  return { members, invites };
};

export const loadPendingDecisionInvites = async ({
  decisionProfileId,
  email,
}: {
  decisionProfileId: string;
  email: string;
}) =>
  db.query.profileInvites.findMany({
    where: {
      profileId: decisionProfileId,
      email: email.toLowerCase(),
      acceptedOn: { isNull: true },
    },
  });

/** The one pending decision invite of the person. Throws when there is none. */
export const loadPendingDecisionInvite = async (person: {
  decisionProfileId: string;
  email: string;
}) => {
  const [invite] = await loadPendingDecisionInvites(person);
  if (!invite) {
    throw new Error('Expected a pending decision invite');
  }
  return invite;
};

/** Accepts the invite to the decision as the person, through the real procedure. */
export const joinDecision = async ({
  decisionProfileId,
  email,
}: {
  decisionProfileId: string;
  email: string;
}) => {
  const caller = await createAuthenticatedCaller(email);
  const invite = await loadPendingDecisionInvite({ decisionProfileId, email });
  await caller.profile.acceptInvite({ inviteId: invite.id });
  return caller;
};

// The harness runs no Redis and the access reads skip the in-process layer: only this probe sees the entry.
export const seedCachedProfileAccess = ({
  authUserId,
  profileId,
  value,
}: {
  authUserId: string;
  profileId: string;
  value: string;
}) =>
  cache({
    type: 'profileUser',
    params: profileUserCacheKey({ user: { id: authUserId }, profileId }),
    fetch: async () => value,
  });

export const readCachedProfileAccess = ({
  authUserId,
  profileId,
  fresh,
}: {
  authUserId: string;
  profileId: string;
  fresh: string;
}) =>
  cache({
    type: 'profileUser',
    params: profileUserCacheKey({ user: { id: authUserId }, profileId }),
    fetch: async () => fresh,
    options: { skipCacheWrite: () => true },
  });

export const deletePendingDecisionInvites = async ({
  decisionProfileId,
  email,
}: {
  decisionProfileId: string;
  email: string;
}) => {
  await db
    .delete(profileInvites)
    .where(
      and(
        eq(profileInvites.profileId, decisionProfileId),
        eq(profileInvites.email, email.toLowerCase()),
        isNull(profileInvites.acceptedOn),
      ),
    );
};

/** Every message and own field of an error and of its causes, as logged. */
export const serializeError = (error: unknown): unknown =>
  error instanceof Error
    ? {
        ...error,
        message: error.message,
        cause: serializeError(error.cause),
      }
    : error;
