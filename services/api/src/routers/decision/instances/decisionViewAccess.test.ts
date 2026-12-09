import {
  TestDecisionsDataManager,
  TestProfileUserDataManager,
  loadPhaseRows,
} from '@op/common/testing';
import { db, eq, sql } from '@op/db/client';
import {
  ProcessStatus,
  ProposalStatus,
  Visibility,
  processInstances,
  proposals,
} from '@op/db/schema';
import { TRPCError } from '@trpc/server';
import { describe, expect, it } from 'vitest';

import { joinDecision } from '../../../test/helpers/phaseInviteeTestUtils';
import { createAuthenticatedCaller } from '../../../test/supabase-utils';

type OnTestFinished = (fn: () => void | Promise<void>) => void;
type Caller = Awaited<ReturnType<typeof createAuthenticatedCaller>>;
type DecisionVisibility = { status: ProcessStatus; isClosed: boolean };

/**
 * A decision with an admin, a submitted proposal and the people around it. The
 * visibility is written last, so the people are invited as an admin would.
 */
async function setupDecision(
  task: { id: string },
  onTestFinished: OnTestFinished,
) {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const accounts = new TestProfileUserDataManager(task.id, onTestFinished);

  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const { instance, organization } = setup;
  const processInstanceId = instance.instance.id;
  const decisionProfileId = instance.profileId;

  const [phase] = await loadPhaseRows(processInstanceId);
  if (!phase) {
    throw new Error('The decision has no phase');
  }

  const adminCaller = await createAuthenticatedCaller(setup.userEmail);

  const proposal = await testData.createProposal({
    userEmail: setup.userEmail,
    processInstanceId,
    proposalData: { title: 'A proposal', description: 'An idea' },
    status: ProposalStatus.SUBMITTED,
  });
  await db
    .update(proposals)
    .set({ visibility: Visibility.VISIBLE })
    .where(eq(proposals.id, proposal.id));

  const createAccount = async () => {
    const account = await accounts.createStandaloneUser();
    accounts.trackProfileInvite(account.email, decisionProfileId);
    return account;
  };

  return {
    slug: instance.slug,
    processInstanceId,
    decisionProfileId,
    proposalProfileId: proposal.profileId,
    adminCaller,

    setVisibility: async ({ status, isClosed }: DecisionVisibility) => {
      await db
        .update(processInstances)
        .set({
          status,
          instanceData: sql`${processInstances.instanceData} || jsonb_build_object('config', coalesce(${processInstances.instanceData}->'config', '{}'::jsonb) || jsonb_build_object('isPrivate', ${isClosed}::boolean))`,
        })
        .where(eq(processInstances.id, processInstanceId));
    },

    /** A member of the decision who is on no phase and outside the owning organization. */
    createDecisionMember: async () => {
      const account = await createAccount();
      await testData.grantProfileAccess(
        decisionProfileId,
        account.authUserId,
        account.email,
        false,
      );
      return createAuthenticatedCaller(account.email);
    },

    /** A member of the organization that owns the decision, and of nothing else. */
    createOrganizationMember: async () => {
      const member = await testData.createMemberUser({ organization });
      return createAuthenticatedCaller(member.email);
    },

    /** Someone on a phase who accepted the invite to the decision. */
    createJoinedInvitee: async () => {
      const account = await createAccount();
      await adminCaller.decision.addPhaseInvitee({
        phaseId: phase.id,
        email: account.email,
      });
      return joinDecision({ decisionProfileId, email: account.email });
    },

    /** Someone invited to a phase before they had an account, who has not accepted. */
    createPendingInvitee: async () => {
      const email = accounts.reserveEmail();
      accounts.trackProfileInvite(email, decisionProfileId);
      await adminCaller.decision.addPhaseInvitee({ phaseId: phase.id, email });
      await accounts.createStandaloneUser(undefined, email);
      return createAuthenticatedCaller(email);
    },

    createStranger: async () =>
      createAuthenticatedCaller((await createAccount()).email),

    makePublic: () => testData.makeDecisionPublic(decisionProfileId),
  };
}

type DecisionFixture = Awaited<ReturnType<typeof setupDecision>>;

const readDecision = (caller: Caller, fixture: DecisionFixture) => [
  caller.decision.getDecisionBySlug({ slug: fixture.slug }),
  caller.decision.getInstance({ instanceId: fixture.processInstanceId }),
  caller.decision.listProposals({
    processInstanceId: fixture.processInstanceId,
  }),
  caller.decision.getProposal({ profileId: fixture.proposalProfileId }),
];

const expectCanView = async (caller: Caller, fixture: DecisionFixture) => {
  const results = await Promise.allSettled(readDecision(caller, fixture));
  expect(results.map(({ status }) => status)).toEqual([
    'fulfilled',
    'fulfilled',
    'fulfilled',
    'fulfilled',
  ]);
};

const expectCannotView = async (caller: Caller, fixture: DecisionFixture) => {
  const results = await Promise.allSettled(readDecision(caller, fixture));
  for (const result of results) {
    expect(result).toMatchObject({
      status: 'rejected',
      reason: { cause: { name: 'UnauthorizedError', statusCode: 403 } },
    });
  }
};

describe.concurrent('who can view a decision', () => {
  it('shows a draft to its admins only', async ({ task, onTestFinished }) => {
    const fixture = await setupDecision(task, onTestFinished);
    const [member, invitee, organizationMember] = await Promise.all([
      fixture.createDecisionMember(),
      fixture.createJoinedInvitee(),
      fixture.createOrganizationMember(),
    ]);
    await fixture.makePublic();
    await fixture.setVisibility({
      status: ProcessStatus.DRAFT,
      isClosed: false,
    });

    await expectCanView(fixture.adminCaller, fixture);
    await expectCannotView(member, fixture);
    await expectCannotView(invitee, fixture);
    await expectCannotView(organizationMember, fixture);
  });

  it('shows a closed process to its admins, phase invitees and the owning organization', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = await setupDecision(task, onTestFinished);
    const [joinedInvitee, pendingInvitee, organizationMember] =
      await Promise.all([
        fixture.createJoinedInvitee(),
        fixture.createPendingInvitee(),
        fixture.createOrganizationMember(),
      ]);
    await fixture.setVisibility({
      status: ProcessStatus.PUBLISHED,
      isClosed: true,
    });

    await expectCanView(fixture.adminCaller, fixture);
    await expectCanView(joinedInvitee, fixture);
    // getDecisionBySlug has no org fallback.
    const [bySlug, ...rest] = await Promise.allSettled(
      readDecision(organizationMember, fixture),
    );
    expect(bySlug?.status).toBe('rejected');
    expect(rest.map(({ status }) => status)).toEqual([
      'fulfilled',
      'fulfilled',
      'fulfilled',
    ]);
    await expectCanView(pendingInvitee, fixture);
  });

  it('hides a closed process from a member of the decision who is on no phase', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = await setupDecision(task, onTestFinished);
    const [member, stranger] = await Promise.all([
      fixture.createDecisionMember(),
      fixture.createStranger(),
    ]);
    await fixture.setVisibility({
      status: ProcessStatus.PUBLISHED,
      isClosed: true,
    });

    await expectCannotView(member, fixture);
    await expectCannotView(stranger, fixture);
  });

  it('shows a closed process with a public grant to everyone', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = await setupDecision(task, onTestFinished);
    const [member, stranger] = await Promise.all([
      fixture.createDecisionMember(),
      fixture.createStranger(),
    ]);
    await fixture.makePublic();
    await fixture.setVisibility({
      status: ProcessStatus.PUBLISHED,
      isClosed: true,
    });

    await expectCanView(member, fixture);
    await expectCanView(stranger, fixture);
  });

  it('shows an open process to its members and phase invitees, not to strangers', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = await setupDecision(task, onTestFinished);
    const [member, pendingInvitee, stranger] = await Promise.all([
      fixture.createDecisionMember(),
      fixture.createPendingInvitee(),
      fixture.createStranger(),
    ]);
    await fixture.setVisibility({
      status: ProcessStatus.PUBLISHED,
      isClosed: false,
    });

    await expectCanView(fixture.adminCaller, fixture);
    await expectCanView(member, fixture);
    await expectCanView(pendingInvitee, fixture);
    await expectCannotView(stranger, fixture);
  });
});

const isNotFound = (error: unknown) =>
  error instanceof TRPCError && error.cause?.name === 'NotFoundError';

const readAroundDecision = {
  results: (caller: Caller, fixture: DecisionFixture) => [
    // The decision has no results: a caller the gate lets in gets NotFound.
    caller.decision
      .getInstanceResults({ instanceId: fixture.processInstanceId })
      .catch((error: unknown) => {
        if (isNotFound(error)) {
          return null;
        }
        throw error;
      }),
    caller.decision.getResultsStats({ instanceId: fixture.processInstanceId }),
  ],
  posts: (caller: Caller, fixture: DecisionFixture) => [
    caller.posts.listProfilePosts({ profileId: fixture.decisionProfileId }),
  ],
  resources: (caller: Caller, fixture: DecisionFixture) => [
    caller.resources.list({ profileId: fixture.decisionProfileId }),
    caller.resources.collections.list({
      profileId: fixture.decisionProfileId,
    }),
  ],
};

describe.concurrent('who can read around a closed decision', () => {
  for (const area of ['results', 'posts', 'resources'] as const) {
    it(`shows its ${area} to phase invitees, not to a member on no phase`, async ({
      task,
      onTestFinished,
    }) => {
      const fixture = await setupDecision(task, onTestFinished);
      const [member, joinedInvitee, pendingInvitee] = await Promise.all([
        fixture.createDecisionMember(),
        fixture.createJoinedInvitee(),
        fixture.createPendingInvitee(),
      ]);
      await fixture.setVisibility({
        status: ProcessStatus.PUBLISHED,
        isClosed: true,
      });

      for (const invitee of [joinedInvitee, pendingInvitee]) {
        const results = await Promise.allSettled(
          readAroundDecision[area](invitee, fixture),
        );
        for (const result of results) {
          expect(result).toMatchObject({ status: 'fulfilled' });
        }
      }

      const denied = await Promise.allSettled(
        readAroundDecision[area](member, fixture),
      );
      for (const result of denied) {
        expect(result).toMatchObject({
          status: 'rejected',
          reason: { cause: { name: 'UnauthorizedError', statusCode: 403 } },
        });
      }
    });
  }
});
