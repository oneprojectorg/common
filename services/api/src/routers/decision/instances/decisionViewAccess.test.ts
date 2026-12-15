import { cache } from '@op/cache';
import { getPresetRules } from '@op/common/client';
import {
  TestDecisionsDataManager,
  TestProfileUserDataManager,
  loadPhaseRows,
} from '@op/common/testing';
import { db, eq, sql } from '@op/db/client';
import {
  EntityType,
  ProcessStatus,
  ProposalStatus,
  Visibility,
  moderationFlags,
  processInstances,
  profileInvites,
  proposals,
} from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import { TRPCError } from '@trpc/server';
import { describe, expect, it, vi } from 'vitest';

import { appRouter } from '../..';
import { createGatingCallers } from '../../../test/helpers/gating/callers';
import { joinDecision } from '../../../test/helpers/phaseInviteeTestUtils';
import {
  createAuthenticatedCaller,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';

vi.mock('@op/cache', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@op/cache')>();
  const { mockIncrementWithStatus } =
    await import('@op/common/testing/mocks/cache');
  return {
    ...actual,
    cache: vi.fn(actual.cache),
    incrementWithStatus: mockIncrementWithStatus,
  };
});

/**
 * The tests run without Redis, so nothing is cached. A decision whose slug or
 * instance id is in here keeps its first snapshot, as Redis would.
 */
const frozenDecisionKeys = new Set<unknown>();
const decisionSnapshots = new Map<string, Promise<unknown>>();
const { cache: actualCache } =
  await vi.importActual<typeof import('@op/cache')>('@op/cache');
vi.mocked(cache).mockImplementation((args) => {
  if (args.type !== 'decision' || !frozenDecisionKeys.has(args.params?.[0])) {
    return actualCache(args);
  }
  const key = JSON.stringify(args.params);
  // A Drizzle query reruns on every await; Promise.resolve runs it once.
  const snapshot = decisionSnapshots.get(key) ?? Promise.resolve(args.fetch());
  decisionSnapshots.set(key, snapshot);
  return snapshot;
});

const createCaller = createCallerFactory(appRouter);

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
    proposalId: proposal.id,
    phaseId: phase.id,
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

    /** A co-author of the proposal, who joined the decision by accepting the invite to it. */
    createCoAuthor: async () => {
      const account = await createAccount();
      accounts.trackProfileInvite(account.email, proposal.profileId);
      await db.insert(profileInvites).values({
        email: account.email,
        profileId: proposal.profileId,
        profileEntityType: EntityType.PROPOSAL,
        accessRoleId: ROLES.MEMBER.id,
        invitedBy: organization.profileId,
      });
      const caller = await createAuthenticatedCaller(account.email);
      await caller.decision.acceptProposalInvite({
        profileId: proposal.profileId,
      });
      return caller;
    },

    /** A member of the decision who holds no role. */
    createMemberWithoutRole: async () => {
      const member = await accounts.createMemberWithoutRole({
        profileId: decisionProfileId,
      });
      return createAuthenticatedCaller(member.email);
    },

    createStranger: async () =>
      createAuthenticatedCaller((await createAccount()).email),

    createSignedOut: async () =>
      createCaller(await createTestContextWithSession(null)),

    makePublic: () => testData.makeDecisionPublic(decisionProfileId),
  };
}

type DecisionFixture = Awaited<ReturnType<typeof setupDecision>>;

const readDecision = (caller: Caller, fixture: DecisionFixture) => [
  caller.decision
    .getDecisionBySlug({ slug: fixture.slug })
    .then(({ id }) => id),
  caller.decision
    .getInstance({ instanceId: fixture.processInstanceId })
    .then(({ id }) => id),
  caller.decision
    .listProposals({ processInstanceId: fixture.processInstanceId })
    .then(({ items }) => items.map(({ id }) => id)),
  caller.decision
    .getProposal({ profileId: fixture.proposalProfileId })
    .then(({ id }) => id),
];

const viewedIds = (fixture: DecisionFixture) => [
  fixture.decisionProfileId,
  fixture.processInstanceId,
  [fixture.proposalId],
  fixture.proposalId,
];

const expectCanView = async (caller: Caller, fixture: DecisionFixture) => {
  await expect(Promise.all(readDecision(caller, fixture))).resolves.toEqual(
    viewedIds(fixture),
  );
};

const unauthorized = {
  status: 'rejected',
  reason: { cause: { name: 'UnauthorizedError', statusCode: 403 } },
};

const expectCannotView = async (caller: Caller, fixture: DecisionFixture) => {
  const results = await Promise.allSettled(readDecision(caller, fixture));
  for (const result of results) {
    expect(result).toMatchObject(unauthorized);
  }
};

describe.concurrent('who can view a decision', () => {
  it('shows a draft to its admins only', async ({ task, onTestFinished }) => {
    const fixture = await setupDecision(task, onTestFinished);
    const [
      member,
      invitee,
      pendingInvitee,
      coAuthor,
      organizationMember,
      signedOut,
      stranger,
    ] = await Promise.all([
      fixture.createDecisionMember(),
      fixture.createJoinedInvitee(),
      fixture.createPendingInvitee(),
      fixture.createCoAuthor(),
      fixture.createOrganizationMember(),
      fixture.createSignedOut(),
      fixture.createStranger(),
    ]);
    await fixture.setVisibility({
      status: ProcessStatus.DRAFT,
      isClosed: false,
    });

    await expectCannotView(signedOut, fixture);

    await fixture.makePublic();

    await expectCanView(fixture.adminCaller, fixture);
    await expectCannotView(stranger, fixture);
    await expectCannotView(member, fixture);
    await expectCannotView(invitee, fixture);
    await expectCannotView(pendingInvitee, fixture);
    await expectCannotView(coAuthor, fixture);
    await expectCannotView(organizationMember, fixture);
    await expectCannotView(signedOut, fixture);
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
    expect(bySlug).toMatchObject(unauthorized);
    expect(rest).toEqual(
      viewedIds(fixture)
        .slice(1)
        .map((value) => ({ status: 'fulfilled', value })),
    );
    await expectCanView(pendingInvitee, fixture);
  });

  it('shows a closed process to a co-author of one of its proposals', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = await setupDecision(task, onTestFinished);
    const [coAuthor, member] = await Promise.all([
      fixture.createCoAuthor(),
      fixture.createDecisionMember(),
    ]);
    await fixture.setVisibility({
      status: ProcessStatus.PUBLISHED,
      isClosed: true,
    });

    await expectCanView(coAuthor, fixture);
    await expectCannotView(member, fixture);
  });

  it('shows a closed process to a signed-out caller only with a public grant', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = await setupDecision(task, onTestFinished);
    const signedOut = await fixture.createSignedOut();
    await fixture.setVisibility({
      status: ProcessStatus.PUBLISHED,
      isClosed: true,
    });

    await expectCannotView(signedOut, fixture);

    await fixture.makePublic();

    await expectCanView(signedOut, fixture);
  });

  it('decides on the current setting when the decision is cached', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = await setupDecision(task, onTestFinished);
    const member = await fixture.createDecisionMember();
    await fixture.setVisibility({
      status: ProcessStatus.PUBLISHED,
      isClosed: false,
    });

    frozenDecisionKeys.add(fixture.slug);
    frozenDecisionKeys.add(fixture.processInstanceId);
    await expectCanView(member, fixture);

    // Written straight to the table, so no cache invalidation runs.
    await fixture.setVisibility({
      status: ProcessStatus.PUBLISHED,
      isClosed: true,
    });

    await expectCannotView(member, fixture);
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

  it('shows an open process to its members, phase invitees and every signed-in account', async ({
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
    await expectCanView(stranger, fixture);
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
        expect(result).toMatchObject(unauthorized);
      }
    });

    it(`hides its ${area} from a stranger, and a draft's from a member`, async ({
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

      for (const result of await Promise.allSettled(
        readAroundDecision[area](stranger, fixture),
      )) {
        expect(result).toMatchObject(unauthorized);
      }

      await fixture.setVisibility({
        status: ProcessStatus.DRAFT,
        isClosed: false,
      });

      for (const result of await Promise.allSettled(
        readAroundDecision[area](member, fixture),
      )) {
        expect(result).toMatchObject(unauthorized);
      }
    });
  }
});

describe.concurrent('what a viewer of a closed decision can do', () => {
  it('lets a phase invitee read the latest selection and report a proposal, not a member on no phase', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = await setupDecision(task, onTestFinished);
    const [member, invitee] = await Promise.all([
      fixture.createDecisionMember(),
      fixture.createJoinedInvitee(),
    ]);
    await fixture.setVisibility({
      status: ProcessStatus.PUBLISHED,
      isClosed: true,
    });
    onTestFinished(async () => {
      await db
        .delete(moderationFlags)
        .where(eq(moderationFlags.itemId, fixture.proposalId));
    });

    const actAs = (caller: Caller) => [
      caller.decision.getLatestSelectionForProposal({
        proposalId: fixture.proposalId,
      }),
      caller.moderation.flagItem({
        itemType: 'proposal',
        itemId: fixture.proposalId,
      }),
    ];

    for (const result of await Promise.allSettled(actAs(member))) {
      expect(result).toMatchObject(unauthorized);
    }

    const [selection, flag] = await Promise.all(actAs(invitee));
    expect(selection).toBeNull();
    expect(flag).toEqual({ flagId: expect.any(String) });
  });
});

const NO_ACCESS = {
  admin: false,
  submitProposals: false,
  vote: false,
  review: false,
  developProposals: false,
  inviteMembers: false,
};

describe.concurrent('an open decision and signed-in accounts', () => {
  it('shows an open process to every signed-in account, not to signed-out or anonymous callers', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = await setupDecision(task, onTestFinished);
    const callers = createGatingCallers(onTestFinished);
    const [networkUser, outsideUser, anonymous, signedOut] = await Promise.all([
      callers.networkJwt(),
      callers.userJwt(),
      callers.anonJwt(),
      callers.noJwt(),
    ]);
    await fixture.setVisibility({
      status: ProcessStatus.PUBLISHED,
      isClosed: false,
    });

    for (const signedIn of [networkUser, outsideUser]) {
      await expectCanView(signedIn, fixture);
      const results = await Promise.allSettled(
        readAroundDecision.results(signedIn, fixture),
      );
      for (const result of results) {
        expect(result).toMatchObject({ status: 'fulfilled' });
      }
    }
    await expectCannotView(anonymous, fixture);
    await expectCannotView(signedOut, fixture);
  });

  it('shows an open process with a public grant to signed-out callers', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = await setupDecision(task, onTestFinished);
    const signedOut = await createGatingCallers(onTestFinished).noJwt();
    await fixture.makePublic();
    await fixture.setVisibility({
      status: ProcessStatus.PUBLISHED,
      isClosed: false,
    });

    await expectCanView(signedOut, fixture);
  });

  it('gives a signed-in account no action on an open process it only views', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = await setupDecision(task, onTestFinished);
    const [stranger, memberWithoutRole] = await Promise.all([
      fixture.createStranger(),
      fixture.createMemberWithoutRole(),
    ]);
    // A current phase that is not invite-only gives its actions to members.
    await fixture.adminCaller.decision.updatePhase({
      phaseId: fixture.phaseId,
      data: { inviteOnly: false, rules: getPresetRules('submissions') },
    });
    await fixture.setVisibility({
      status: ProcessStatus.PUBLISHED,
      isClosed: false,
    });

    const [memberView, bySlug, instance] = await Promise.all([
      memberWithoutRole.decision.getDecisionBySlug({ slug: fixture.slug }),
      stranger.decision.getDecisionBySlug({ slug: fixture.slug }),
      stranger.decision.getInstance({ instanceId: fixture.processInstanceId }),
    ]);
    expect(memberView.processInstance.access?.submitProposals).toBe(true);
    expect(bySlug.processInstance.access).toMatchObject(NO_ACCESS);
    expect(instance.access).toMatchObject(NO_ACCESS);

    await expect(
      stranger.decision.createProposal({
        processInstanceId: fixture.processInstanceId,
        proposalData: { title: 'Not mine to submit' },
      }),
    ).rejects.toMatchObject({
      cause: { name: 'UnauthorizedError', statusCode: 403 },
    });
  });
});
