import { mockCollab } from '@op/collab/testing';
import { parseProposalData } from '@op/common';
import type { VoterEnrolmentRule } from '@op/common/client';
import {
  TestDecisionsDataManager,
  loadPhaseRows,
  schemaWithRankedBudgetPipeline,
} from '@op/common/testing';
import {
  createDecisionBoundary,
  ensureProposalCategoryTerms,
} from '@op/common/testing/data';
import { db } from '@op/db/client';
import { ProcessStatus, ProposalStatus, taxonomyTerms } from '@op/db/schema';
import { inArray } from 'drizzle-orm';

import { createAuthenticatedCaller } from '../supabase-utils';
import type { GatingCaller } from './gating/callers';
import {
  type DecisionGatingCells,
  accessTierGatingCell,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from './gating/decision';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

interface BallotSchemaOptions {
  ranked?: boolean;
  /** False leaves external ballots off in the voting phase. */
  externalBallots?: boolean;
  /** Null leaves the voting phase without a cap. */
  maxVotesPerMember?: number | null;
  /** The most one voter's choices may cost in total, in USD. */
  voterBudget?: number;
  /** True holds the selection into the voting phase for an admin's approval. */
  needsApproval?: boolean;
  enrolment?: VoterEnrolmentRule;
  /** False gives the voting phase a pipeline that scores no rank points and spends no budget. */
  rankedChoiceBudget?: boolean;
  /** True adds a develop phase ("develop") between submission and voting. */
  hasDevelopPhase?: boolean;
  /** Phases that take no votes and allow external ballots, by id. */
  printPhaseIds?: string[];
}

interface BallotProposalSeed {
  title: string;
  /** The cost of the proposal, in USD. */
  budget?: number;
  /** A pin; a boundary that holds it tags the proposal with its category. */
  location?: { lat: number; lng: number };
}

export const INSIDE_DISTRICT_FIVE = { lat: 40.5, lng: -73.5 };
export const INSIDE_DISTRICT_SEVEN = { lat: 10.5, lng: 10.5 };

const DISTRICT_SEVEN_RING: [number, number][] = [
  [10, 10],
  [11, 10],
  [11, 11],
  [10, 11],
  [10, 10],
];

/** Submission, then a ranked voting phase that spends a budget, then results. */
export function buildBallotSchema({
  ranked = true,
  externalBallots = true,
  maxVotesPerMember = 5,
  voterBudget,
  needsApproval = false,
  enrolment,
  rankedChoiceBudget = true,
  hasDevelopPhase = false,
  printPhaseIds = [],
}: BallotSchemaOptions = {}) {
  const developPhase = {
    id: 'develop',
    name: 'Develop',
    rules: {
      proposals: { submit: true, develop: true },
      voting: {
        submit: false,
        externalBallots: printPhaseIds.includes('develop'),
      },
      advancement: { method: 'manual' as const, needsApproval: false },
    },
    // Selects the proposals that leave the phase; no ballot states its budget.
    selectionPipeline: {
      version: '1.0.0',
      blocks: [{ id: 'fit', type: 'budget' as const, budget: 400_000 }],
    },
  };

  return {
    ...schemaWithRankedBudgetPipeline,
    id: 'external-ballot',
    name: 'External ballot',
    phases: schemaWithRankedBudgetPipeline.phases.flatMap((phase) => {
      if (phase.id === 'voting' && hasDevelopPhase) {
        return [developPhase, toBallotPhase(phase)];
      }

      return [toBallotPhase(phase)];
    }),
  };

  function toBallotPhase(
    phase: (typeof schemaWithRankedBudgetPipeline.phases)[number],
  ) {
    if (phase.id === 'submission') {
      return {
        ...phase,
        rules: {
          ...phase.rules,
          voting: {
            ...phase.rules.voting,
            externalBallots: printPhaseIds.includes('submission'),
          },
          advancement: { method: 'manual' as const, needsApproval },
        },
      };
    }

    if (phase.id === 'voting') {
      return {
        ...phase,
        rules: {
          ...phase.rules,
          voting: {
            submit: true,
            ranked,
            externalBallots,
            ...(maxVotesPerMember !== null && { maxVotesPerMember }),
            ...(voterBudget !== undefined && { voterBudget }),
            ...(enrolment && { enrolment }),
          },
        },
        ...(!rankedChoiceBudget && {
          selectionPipeline: { version: '1.0.0', blocks: [] },
        }),
      };
    }

    return phase;
  }
}

/**
 * A published decision whose admin is `setup.user`, with one submitted
 * proposal per seed (short codes 101, 102, … in seed order), advanced into
 * its voting phase unless `advance` is false. With `hasDevelopPhase` it stops
 * in the develop phase, with the selection into that phase confirmed.
 */
export async function setupBallotDecision(
  testData: TestDecisionsDataManager,
  {
    proposals: seeds,
    budget,
    advance = true,
    beforeProposals,
    ...schemaOptions
  }: BallotSchemaOptions & {
    proposals: BallotProposalSeed[];
    /** The budget the voting phase's pipeline spends, in USD. */
    budget?: number;
    advance?: boolean;
    /** Runs after the decision exists and before its proposals, e.g. to import boundaries. */
    beforeProposals?: (decision: { profileId: string }) => Promise<void>;
  },
) {
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    status: ProcessStatus.PUBLISHED,
    processSchema: buildBallotSchema(schemaOptions),
  });
  const instanceId = setup.instance.instance.id;
  const profileId = setup.instance.profileId;
  const adminCaller = await createAuthenticatedCaller(setup.userEmail);

  await beforeProposals?.({ profileId });

  const proposals = [];
  // One at a time, so the short codes follow the seed order.
  for (const seed of seeds) {
    proposals.push(
      await createBallotProposal(testData, {
        userEmail: setup.userEmail,
        instanceId,
        seed,
      }),
    );
  }

  if (budget !== undefined) {
    const votingPhase = (await loadPhaseRows(instanceId)).find(
      (row) => row.data.phaseId === 'voting',
    );
    if (!votingPhase) {
      throw new Error(`Instance ${instanceId} has no voting phase row`);
    }
    await adminCaller.decision.updatePhase({
      phaseId: votingPhase.id,
      data: { settings: { budget } },
    });
  }

  if (advance) {
    const toPhaseId = schemaOptions.hasDevelopPhase ? 'develop' : 'voting';
    const advanced = await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId,
    });
    if (advanced.conflict) {
      throw new Error(`Instance ${instanceId} did not advance to ${toPhaseId}`);
    }
  }

  return { setup, instanceId, profileId, proposals, adminCaller };
}

/** A caller who can read the decision but does not administer it. */
export async function createBallotMemberCaller(
  testData: TestDecisionsDataManager,
  decision: {
    setup: { organization: { id: string } };
    profileId: string;
  },
) {
  const member = await testData.createMemberUser({
    organization: decision.setup.organization,
    instanceProfileIds: [decision.profileId],
  });

  return createAuthenticatedCaller(member.email);
}

/** Two boundaries of the decision, each linked to its own category. */
export async function createBallotDistricts({
  profileId,
  label,
  onTestFinished,
}: {
  profileId: string;
  /** Makes the category names unique to the test. */
  label: string;
  onTestFinished: OnTestFinished;
}) {
  const names = {
    five: `District 5 ${label}`,
    seven: `District 7 ${label}`,
  };
  const [termFive, termSeven] = await ensureProposalCategoryTerms([
    names.five,
    names.seven,
  ]);
  if (!termFive || !termSeven) {
    throw new Error('The district category terms were not created');
  }
  onTestFinished(async () => {
    await db
      .delete(taxonomyTerms)
      .where(
        inArray(taxonomyTerms.id, [
          termFive.taxonomyTermId,
          termSeven.taxonomyTermId,
        ]),
      );
  });
  await createDecisionBoundary({
    profileId,
    name: names.five,
    taxonomyTermId: termFive.taxonomyTermId,
  });
  await createDecisionBoundary({
    profileId,
    name: names.seven,
    taxonomyTermId: termSeven.taxonomyTermId,
    ring: DISTRICT_SEVEN_RING,
  });

  return {
    five: { id: termFive.taxonomyTermId, name: names.five },
    seven: { id: termSeven.taxonomyTermId, name: names.seven },
  };
}

/**
 * The four gating cells of a ballot batch procedure on a network tier: the
 * tier gate stops every caller below the network, and admits the admin.
 */
export function externalBallotBatchGatingCells(
  call: (
    caller: GatingCaller,
    decision: { instanceId: string },
  ) => Promise<unknown>,
): DecisionGatingCells {
  const seed = async (
    testData: TestDecisionsDataManager,
  ): Promise<{ instanceId: string; userEmail: string }> => {
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    return {
      instanceId: setup.instance.instance.id,
      userEmail: setup.userEmail,
    };
  };

  return {
    noJwtNonPublic: accessTierGatingCell(
      'rejects a caller with no JWT at the tier gate',
      async ({ task, onTestFinished, callers }) => {
        const decision = await seed(
          new TestDecisionsDataManager(task.id, onTestFinished),
        );
        await expectFailsAccessTierGate(
          call(await callers.noJwt(), decision),
          'none',
        );
      },
    ),
    anonJwtNonPublic: accessTierGatingCell(
      'rejects an anonymous caller at the tier gate',
      async ({ task, onTestFinished, callers }) => {
        const decision = await seed(
          new TestDecisionsDataManager(task.id, onTestFinished),
        );
        await expectFailsAccessTierGate(
          call(await callers.anonJwt(), decision),
          'anon',
        );
      },
    ),
    userJwtNonPublic: accessTierGatingCell(
      'rejects a caller outside the network at the tier gate',
      async ({ task, onTestFinished, callers }) => {
        const decision = await seed(
          new TestDecisionsDataManager(task.id, onTestFinished),
        );
        await expectFailsAccessTierGate(
          call(await callers.userJwt(), decision),
          'user',
        );
      },
    ),
    networkJwtNonPublic: accessTierGatingCell(
      'admits the decision admin past the tier gate',
      async ({ task, onTestFinished, callers }) => {
        const decision = await seed(
          new TestDecisionsDataManager(task.id, onTestFinished),
        );
        await expectPassesAccessTierGate(
          call(await callers.networkJwt(decision.userEmail), decision),
        );
      },
    ),
  };
}

async function createBallotProposal(
  testData: TestDecisionsDataManager,
  {
    userEmail,
    instanceId,
    seed,
  }: { userEmail: string; instanceId: string; seed: BallotProposalSeed },
) {
  const budget =
    seed.budget === undefined
      ? undefined
      : { amount: seed.budget, currency: 'USD' };
  const proposal = await testData.createProposal({
    userEmail,
    processInstanceId: instanceId,
    proposalData: {
      title: seed.title,
      ...(budget && { budget }),
      ...(seed.location && { location: seed.location }),
    },
    status: ProposalStatus.SUBMITTED,
  });
  const { collaborationDocId } = parseProposalData(proposal.proposalData);
  if (!collaborationDocId) {
    throw new Error(`Proposal "${seed.title}" has no collaboration document`);
  }
  // Costs are priced from the live document, so it must carry the budget.
  mockCollab.setDocFragments(collaborationDocId, {
    title: seed.title,
    ...(budget && { budget: JSON.stringify(budget) }),
  });

  return proposal;
}
