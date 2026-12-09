import { ProcessStatus } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import {
  loadInviteeRows,
  loadMemberGrants,
  loadPendingDecisionInvite,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';
import {
  type OnTestFinished,
  createUnauthenticatedCaller,
} from '../../../test/helpers/phaseTestUtils';
import { createAuthenticatedCaller } from '../../../test/supabase-utils';

type Caller = Awaited<ReturnType<typeof createAuthenticatedCaller>>;
type GuardedPhase = Awaited<ReturnType<typeof setupGuardedPhase>>;

const CALLERS: {
  kind: string;
  createCaller: (setup: GuardedPhase) => Promise<Caller>;
}[] = [
  {
    kind: 'a signed-in person with no membership',
    createCaller: ({ createOutsiderCaller }) => createOutsiderCaller(),
  },
  {
    kind: 'a member of the decision who is not an admin',
    createCaller: ({ createMemberCaller }) => createMemberCaller(),
  },
  {
    kind: 'an admin of another decision',
    createCaller: async ({ other }) => other.adminCaller,
  },
  {
    kind: 'an invitee of the phase who joined the decision',
    createCaller: async ({ decisionProfileId, joinedEmail }) => {
      const caller = await createAuthenticatedCaller(joinedEmail);
      const invite = await loadPendingDecisionInvite({
        decisionProfileId,
        email: joinedEmail,
      });
      await caller.profile.acceptInvite({ inviteId: invite.id });
      return caller;
    },
  },
  {
    kind: 'an invitee of the phase who has not joined the decision',
    createCaller: ({ inviteeEmail }) => createAuthenticatedCaller(inviteeEmail),
  },
];

// Each call would change the rows if it were let through.
const ENDPOINTS: {
  endpoint: string;
  call: (caller: Caller, setup: GuardedPhase) => Promise<unknown>;
}[] = [
  {
    endpoint: 'listPhaseInvitees',
    call: (caller, { phase }) =>
      caller.decision.listPhaseInvitees({ phaseId: phase.id }),
  },
  {
    endpoint: 'addPhaseInvitee',
    call: (caller, { phase, candidateEmail }) =>
      caller.decision.addPhaseInvitee({
        phaseId: phase.id,
        email: candidateEmail,
      }),
  },
  {
    endpoint: 'removePhaseInvitee',
    call: (caller, { phase, inviteeEmail }) =>
      caller.decision.removePhaseInvitee({
        phaseId: phase.id,
        email: inviteeEmail,
      }),
  },
  {
    endpoint: 'resendPhaseInvite',
    call: (caller, { phase, inviteeEmail }) =>
      caller.decision.resendPhaseInvite({
        phaseId: phase.id,
        email: inviteeEmail,
      }),
  },
  {
    endpoint: 'sendPhaseInvites',
    call: (caller, { phase }) =>
      caller.decision.sendPhaseInvites({ phaseId: phase.id }),
  },
  {
    endpoint: 'copyPhaseInvitees',
    call: (caller, { phase, sourcePhase }) =>
      caller.decision.copyPhaseInvitees({
        phaseId: phase.id,
        sourcePhaseId: sourcePhase.id,
      }),
  },
  {
    // The admin of the other decision administers this source.
    endpoint: 'copyPhaseInvitees from a phase of another decision',
    call: (caller, { phase, other }) =>
      caller.decision.copyPhaseInvitees({
        phaseId: phase.id,
        sourcePhaseId: other.phase.id,
      }),
  },
];

describe.concurrent.each(CALLERS)(
  'phase invitees, called by $kind',
  ({ createCaller }) => {
    it.for(ENDPOINTS)(
      'refuses $endpoint and changes no row',
      async ({ call }, { task, onTestFinished }) => {
        const setup = await setupGuardedPhase(task, onTestFinished);
        const caller = await createCaller(setup);
        const loadRows = () =>
          loadInviteeRows({
            phaseProfileId: setup.phase.profileId,
            decisionProfileId: setup.decisionProfileId,
          });
        const before = await loadRows();
        expect(before.members).toHaveLength(2);

        await expect(call(caller, setup)).rejects.toMatchObject({
          cause: { name: 'UnauthorizedError' },
        });

        expect(await loadRows()).toEqual(before);
      },
    );
  },
);

describe.concurrent('phase invitees, called by an admin of another decision', () => {
  it('refuses a copy into their own phase from a phase of this decision, and adds nobody', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, other } = await setupGuardedPhase(task, onTestFinished);
    const loadRows = () =>
      loadInviteeRows({
        phaseProfileId: other.phase.profileId,
        decisionProfileId: other.decisionProfileId,
      });
    const before = await loadRows();

    await expect(
      other.adminCaller.decision.copyPhaseInvitees({
        phaseId: other.phase.id,
        sourcePhaseId: phase.id,
      }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });

    expect(await loadRows()).toEqual(before);
  });
});

describe.concurrent('phase invitees', () => {
  it('lets only an admin of the decision read and change the invite list of a phase', async ({
    task,
    onTestFinished,
  }) => {
    const {
      phase,
      adminCaller,
      createMemberCaller,
      createAccount,
      listInvited,
    } = await setupInviteePhase(task, onTestFinished);
    const invitee = await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: (await createAccount()).email,
    });
    const newcomer = await createAccount();
    const onPhase = { phaseId: phase.id };
    const ofInvitee = { ...onPhase, email: invitee.email };

    const callEach = (
      caller: Awaited<ReturnType<typeof createMemberCaller>>,
    ) => [
      () => caller.decision.listPhaseInvitees(onPhase),
      () =>
        caller.decision.addPhaseInvitee({ ...onPhase, email: newcomer.email }),
      () => caller.decision.removePhaseInvitee(ofInvitee),
      () => caller.decision.resendPhaseInvite(ofInvitee),
      () =>
        caller.decision.copyPhaseInvitees({
          ...onPhase,
          sourcePhaseId: phase.id,
        }),
    ];

    for (const call of callEach(await createMemberCaller())) {
      await expect(call()).rejects.toMatchObject({
        cause: { name: 'UnauthorizedError' },
      });
    }
    for (const call of callEach(await createUnauthenticatedCaller())) {
      await expect(call()).rejects.toMatchObject({
        cause: { name: 'AccessTierError', callerTier: 'none' },
      });
    }

    expect(await listInvited(phase.id)).toMatchObject([
      { email: invitee.email },
    ]);
    expect(
      await loadMemberGrants({
        profileId: phase.profileId,
        authUserId: newcomer.authUserId,
      }),
    ).toEqual([]);
  });
});

/**
 * A published decision whose phase holds two accounts and a place for an email
 * with no account, beside a second phase and a second decision to copy from.
 */
async function setupGuardedPhase(
  task: { id: string },
  onTestFinished: OnTestFinished,
) {
  const setup = await setupInviteePhase(task, onTestFinished);
  const other = await setupInviteePhase(
    { id: `${task.id}-other` },
    onTestFinished,
  );
  const { phase, adminCaller, addPhase, createAccount, createNewcomer } = setup;
  const sourcePhase = await addPhase();
  await adminCaller.decision.updateDecisionInstance({
    instanceId: phase.processInstanceId,
    status: ProcessStatus.PUBLISHED,
  });

  const [invitee, joined, candidate, sourceOnly, otherOnly] = await Promise.all(
    [
      createAccount(),
      createAccount(),
      createAccount(),
      createAccount(),
      other.createAccount(),
    ],
  );
  for (const email of [invitee.email, joined.email]) {
    await adminCaller.decision.addPhaseInvitee({ phaseId: phase.id, email });
  }
  await adminCaller.decision.sendPhaseInvites({ phaseId: phase.id });
  // Added after the send, so sendPhaseInvites has an invite left to create.
  await adminCaller.decision.addPhaseInvitee({
    phaseId: phase.id,
    email: createNewcomer().email,
  });
  await adminCaller.decision.addPhaseInvitee({
    phaseId: sourcePhase.id,
    email: sourceOnly.email,
  });
  await other.adminCaller.decision.addPhaseInvitee({
    phaseId: other.phase.id,
    email: otherOnly.email,
  });

  return {
    ...setup,
    other,
    sourcePhase,
    inviteeEmail: invitee.email,
    joinedEmail: joined.email,
    candidateEmail: candidate.email,
  };
}
