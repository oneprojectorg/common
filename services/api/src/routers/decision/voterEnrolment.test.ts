import { mockCollab } from '@op/collab/testing';
import type { VoterEnrolmentRule } from '@op/common/client';
import {
  TestDecisionsDataManager,
  addProposalToCategory,
  ensureProposalCategoryTerms,
} from '@op/common/testing';
import {
  ProcessStatus,
  ProposalStatus,
  processInstances,
  taxonomyTerms,
} from '@op/db/schema';
import { db, eq, inArray } from '@op/db/test';
import { describe, expect, it } from 'vitest';

import { injectInstanceCategories } from '../../test/helpers/categoryTestUtils';
import { createGatingCallers } from '../../test/helpers/gating/callers';
import type { GatingCaller } from '../../test/helpers/gating/callers';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating/decision';

const ATTESTATION = 'I affirm that I meet the eligibility requirements.';

/** The decision this file seeds: a submission phase, then a voting phase. */
const buildSchema = (enrolment: VoterEnrolmentRule | undefined) => ({
  id: 'voter-enrolment-router',
  version: '1.0.0',
  name: 'Voter enrolment router',
  description: 'A voting phase with an optional enrolment step',
  phases: [
    {
      id: 'submission',
      name: 'Submission',
      rules: {
        proposals: { submit: true },
        voting: { submit: false },
        advancement: { method: 'manual' as const },
      },
    },
    {
      id: 'voting',
      name: 'Voting',
      rules: {
        proposals: { submit: false },
        voting: { submit: true, ...(enrolment && { enrolment }) },
        advancement: { method: 'manual' as const },
      },
    },
  ],
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A decision whose process has two categories, A and B, each with one
 * submitted proposal tagged with it, and a third term, Elsewhere, that is not
 * one of its categories. Sits in the voting phase unless told otherwise.
 */
async function seedEnrolmentDecision(
  testData: TestDecisionsDataManager,
  {
    label,
    onTestFinished,
    enrolment = {
      attestation: ATTESTATION,
      boundary: true,
      chooseCategory: true,
    },
    phase = 'voting',
    isPublic = false,
  }: {
    label: string;
    onTestFinished: (fn: () => Promise<void>) => void;
    enrolment?: VoterEnrolmentRule;
    phase?: 'submission' | 'voting';
    isPublic?: boolean;
  },
) {
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    status: ProcessStatus.PUBLISHED,
    processSchema: buildSchema(enrolment),
  });
  const instanceId = setup.instance.instance.id;

  const labels = {
    a: `Area A ${label}`,
    b: `Area B ${label}`,
    elsewhere: `Elsewhere ${label}`,
  };
  const [termA, termB, elsewhere] = await ensureProposalCategoryTerms([
    labels.a,
    labels.b,
    labels.elsewhere,
  ]);
  if (!termA || !termB || !elsewhere) {
    throw new Error('Seeding produced no terms');
  }
  onTestFinished(async () => {
    await db
      .delete(taxonomyTerms)
      .where(
        inArray(taxonomyTerms.id, [
          termA.taxonomyTermId,
          termB.taxonomyTermId,
          elsewhere.taxonomyTermId,
        ]),
      );
  });

  // Before anything reads the categories, which are cached per instance.
  await injectInstanceCategories(
    instanceId,
    [labels.a, labels.b].map((categoryLabel) => ({
      id: categoryLabel,
      label: categoryLabel,
      description: '',
    })),
  );

  const [proposalA, proposalB] = await Promise.all(
    ['Proposal in A', 'Proposal in B'].map((title) =>
      testData.createProposal({
        userEmail: setup.userEmail,
        processInstanceId: instanceId,
        proposalData: { title },
        status: ProposalStatus.SUBMITTED,
      }),
    ),
  );
  if (!proposalA || !proposalB) {
    throw new Error('Seeding produced no proposals');
  }
  // Voting reads the live document, so it must match the snapshot.
  for (const { proposal, title } of [
    { proposal: proposalA, title: 'Proposal in A' },
    { proposal: proposalB, title: 'Proposal in B' },
  ]) {
    const data = proposal.proposalData;
    const collaborationDocId = isRecord(data)
      ? data.collaborationDocId
      : undefined;
    if (typeof collaborationDocId === 'string') {
      mockCollab.setDocFragments(collaborationDocId, { title });
    }
  }
  await addProposalToCategory({
    proposalId: proposalA.id,
    taxonomyTermId: termA.taxonomyTermId,
  });
  await addProposalToCategory({
    proposalId: proposalB.id,
    taxonomyTermId: termB.taxonomyTermId,
  });

  // A raw move, not `advancePhase`: the transition would decide which
  // proposals advance, and this file wants both on the ballot as seeded.
  await db
    .update(processInstances)
    .set({ currentStateId: phase })
    .where(eq(processInstances.id, instanceId));

  if (isPublic) {
    await testData.makeDecisionPublic(setup.instance.profileId);
  }

  return {
    setup,
    instanceId,
    labels,
    terms: { a: termA, b: termB, elsewhere },
    proposals: { a: proposalA, b: proposalB },
  };
}

type Seeded = Awaited<ReturnType<typeof seedEnrolmentDecision>>;

/**
 * Gating for an enrolment write on the confirmed-user tier: no session and an
 * anonymous session fail at the gate; a confirmed account passes it, and the
 * service refuses it on a decision it cannot read; the decision's member gets
 * through.
 */
const describeEnrolmentWriteGating = (
  name: string,
  call: (caller: GatingCaller, seeded: Seeded) => Promise<unknown>,
  /** The member's decision; one with no enrolment step stops before any geocode. */
  memberPhase: 'submission' | 'voting' = 'voting',
) =>
  describeDecisionAccessTierGating(name, {
    noJwtNonPublic: accessTierGatingCell(
      'rejects no-JWT caller at the tier gate',
      async ({ task, onTestFinished, callers }) => {
        const testData = new TestDecisionsDataManager(task.id, onTestFinished);
        const seeded = await seedEnrolmentDecision(testData, {
          label: task.id,
          onTestFinished,
        });

        await expectFailsAccessTierGate(
          call(await callers.noJwt(), seeded),
          'none',
        );
      },
    ),

    anonJwtNonPublic: accessTierGatingCell(
      'rejects anon-JWT caller at the tier gate',
      async ({ task, onTestFinished, callers }) => {
        const testData = new TestDecisionsDataManager(task.id, onTestFinished);
        const seeded = await seedEnrolmentDecision(testData, {
          label: task.id,
          onTestFinished,
        });

        await expectFailsAccessTierGate(
          call(await callers.anonJwt(), seeded),
          'anon',
        );
      },
    ),

    userJwtNonPublic: accessTierGatingCell(
      'admits user-JWT caller past the tier gate, then the service refuses a caller who cannot read the decision',
      async ({ task, onTestFinished, callers }) => {
        const testData = new TestDecisionsDataManager(task.id, onTestFinished);
        const seeded = await seedEnrolmentDecision(testData, {
          label: task.id,
          onTestFinished,
        });

        const calling = call(await callers.userJwt(), seeded);

        await expectPassesAccessTierGate(calling);
        await expect(calling).rejects.toMatchObject({
          cause: { name: 'UnauthorizedError' },
        });
      },
    ),

    networkJwtNonPublic: accessTierGatingCell(
      "admits the decision's member",
      async ({ task, onTestFinished, callers }) => {
        const testData = new TestDecisionsDataManager(task.id, onTestFinished);
        const seeded = await seedEnrolmentDecision(testData, {
          label: task.id,
          onTestFinished,
          phase: memberPhase,
        });

        await expectPassesAccessTierGate(
          call(await callers.networkJwt(seeded.setup.userEmail), seeded),
        );
      },
    ),
  });

describeDecisionAccessTierGating('getVoterEnrolment', {
  noJwtNonPublic: accessTierGatingCell(
    'admits no-JWT caller past the tier gate, then the service refuses a decision that is not public',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { instanceId } = await seedEnrolmentDecision(testData, {
        label: task.id,
        onTestFinished,
      });
      const caller = await callers.noJwt();
      const reading = caller.decision.getVoterEnrolment({
        processInstanceId: instanceId,
      });

      await expectPassesAccessTierGate(reading);
      await expect(reading).rejects.toMatchObject({
        cause: { name: 'UnauthorizedError' },
      });
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'admits anon-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { instanceId } = await seedEnrolmentDecision(testData, {
        label: task.id,
        onTestFinished,
      });
      const caller = await callers.anonJwt();

      await expectPassesAccessTierGate(
        caller.decision.getVoterEnrolment({ processInstanceId: instanceId }),
      );
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'admits user-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { instanceId } = await seedEnrolmentDecision(testData, {
        label: task.id,
        onTestFinished,
      });
      const caller = await callers.userJwt();

      await expectPassesAccessTierGate(
        caller.decision.getVoterEnrolment({ processInstanceId: instanceId }),
      );
    },
  ),

  networkJwtNonPublic: accessTierGatingCell(
    "returns the rule and the first step to the decision's member",
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { setup, instanceId } = await seedEnrolmentDecision(testData, {
        label: task.id,
        onTestFinished,
      });
      const caller = await callers.networkJwt(setup.userEmail);

      await expect(
        caller.decision.getVoterEnrolment({ processInstanceId: instanceId }),
      ).resolves.toEqual({
        rule: {
          attestation: ATTESTATION,
          boundary: true,
          chooseCategory: true,
        },
        enrolment: {
          step: 'awaiting_category',
          taxonomyTermId: null,
          termLabel: null,
          enrolledAt: null,
        },
      });
    },
  ),
});

describeEnrolmentWriteGating(
  'resolveVoterAddress',
  (caller, { instanceId }) =>
    caller.decision.resolveVoterAddress({
      processInstanceId: instanceId,
      address: '375 S High St',
    }),
  'submission',
);

describeEnrolmentWriteGating('chooseVoterCategory', (caller, seeded) =>
  caller.decision.chooseVoterCategory({
    processInstanceId: seeded.instanceId,
    taxonomyTermId: seeded.terms.a.taxonomyTermId,
  }),
);

describeEnrolmentWriteGating(
  'affirmVoterAttestation',
  (caller, { instanceId }) =>
    caller.decision.affirmVoterAttestation({ processInstanceId: instanceId }),
);

describe.concurrent('getVoterEnrolment', () => {
  it('given a public decision whose voting phase enrols voters, when a visitor with no session reads it, then the rule comes back without an enrolment', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId } = await seedEnrolmentDecision(testData, {
      label: task.id,
      onTestFinished,
      isPublic: true,
    });
    const caller = await createGatingCallers(onTestFinished).noJwt();

    await expect(
      caller.decision.getVoterEnrolment({ processInstanceId: instanceId }),
    ).resolves.toEqual({
      rule: { attestation: ATTESTATION, boundary: true, chooseCategory: true },
      enrolment: null,
    });
  });

  it('given a public decision whose current phase has no enrolment step, when a visitor with no session reads it, then there is neither a rule nor an enrolment', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId } = await seedEnrolmentDecision(testData, {
      label: task.id,
      onTestFinished,
      phase: 'submission',
      isPublic: true,
    });
    const caller = await createGatingCallers(onTestFinished).noJwt();

    await expect(
      caller.decision.getVoterEnrolment({ processInstanceId: instanceId }),
    ).resolves.toEqual({ rule: null, enrolment: null });
  });

  it("given the decision's member has enrolled, when a public voter reads the state, then they see no enrolment of their own", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, terms } = await seedEnrolmentDecision(testData, {
      label: task.id,
      onTestFinished,
      isPublic: true,
    });
    const callers = createGatingCallers(onTestFinished);
    const member = await callers.networkJwt(setup.userEmail);
    await member.decision.chooseVoterCategory({
      processInstanceId: instanceId,
      taxonomyTermId: terms.a.taxonomyTermId,
    });
    await member.decision.affirmVoterAttestation({
      processInstanceId: instanceId,
    });
    const voter = await callers.userJwt();

    await expect(
      voter.decision.getVoterEnrolment({ processInstanceId: instanceId }),
    ).resolves.toMatchObject({
      enrolment: { taxonomyTermId: null, enrolledAt: null },
    });
  });

  it('given a decision that is not public, when a confirmed account outside it reads the state, then the read is refused', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId } = await seedEnrolmentDecision(testData, {
      label: task.id,
      onTestFinished,
    });
    const outsider = await createGatingCallers(onTestFinished).userJwt();

    await expect(
      outsider.decision.getVoterEnrolment({ processInstanceId: instanceId }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });
});

describe.concurrent('enrolling by choosing a category', () => {
  it('given a public decision, when a confirmed voter outside the decision chooses a category and affirms, then they can vote for a proposal in that category and not for one outside it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, labels, terms, proposals } =
      await seedEnrolmentDecision(testData, {
        label: task.id,
        onTestFinished,
        isPublic: true,
      });
    const voter = await createGatingCallers(onTestFinished).userJwt();
    const input = { processInstanceId: instanceId };

    await expect(
      voter.decision.getVoterEnrolment(input),
    ).resolves.toMatchObject({
      enrolment: { step: 'awaiting_category', taxonomyTermId: null },
    });

    await expect(
      voter.decision.chooseVoterCategory({
        ...input,
        taxonomyTermId: terms.a.taxonomyTermId,
      }),
    ).resolves.toEqual({
      taxonomyTermId: terms.a.taxonomyTermId,
      enrolledAt: null,
    });
    await expect(
      voter.decision.getVoterEnrolment(input),
    ).resolves.toMatchObject({
      enrolment: {
        step: 'awaiting_attestation',
        taxonomyTermId: terms.a.taxonomyTermId,
        termLabel: labels.a,
      },
    });

    await voter.decision.affirmVoterAttestation(input);
    await expect(
      voter.decision.getVoterEnrolment(input),
    ).resolves.toMatchObject({
      enrolment: { step: 'enrolled', termLabel: labels.a },
    });

    await expect(
      voter.decision.submitVote({
        ...input,
        selectedProposalIds: [proposals.b.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'VoteOutsideCategoryError' } });

    const vote = await voter.decision.submitVote({
      ...input,
      selectedProposalIds: [proposals.a.id],
    });
    expect(vote.selectedProposalIds).toEqual([proposals.a.id]);
  });

  it('given a public voter who has not enrolled, when they vote, then the vote is refused as not enrolled', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, proposals } = await seedEnrolmentDecision(testData, {
      label: task.id,
      onTestFinished,
      isPublic: true,
    });
    const voter = await createGatingCallers(onTestFinished).userJwt();

    await expect(
      voter.decision.submitVote({
        processInstanceId: instanceId,
        selectedProposalIds: [proposals.a.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'VoterNotEnrolledError' } });
  });

  it('given a term that is not one of the process categories, when the voter chooses it, then the choice is refused and the voter still has no category', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, terms } = await seedEnrolmentDecision(testData, {
      label: task.id,
      onTestFinished,
      isPublic: true,
    });
    const voter = await createGatingCallers(onTestFinished).userJwt();
    const input = { processInstanceId: instanceId };

    await expect(
      voter.decision.chooseVoterCategory({
        ...input,
        taxonomyTermId: terms.elsewhere.taxonomyTermId,
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    await expect(
      voter.decision.getVoterEnrolment(input),
    ).resolves.toMatchObject({
      enrolment: { step: 'awaiting_category', taxonomyTermId: null },
    });
    await expect(
      voter.decision.affirmVoterAttestation(input),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });

  it('given a rule that does not let voters choose, when the voter chooses a process category, then the choice is refused', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, terms } = await seedEnrolmentDecision(testData, {
      label: task.id,
      onTestFinished,
      enrolment: { attestation: ATTESTATION, boundary: true },
      isPublic: true,
    });
    const voter = await createGatingCallers(onTestFinished).userJwt();

    await expect(
      voter.decision.chooseVoterCategory({
        processInstanceId: instanceId,
        taxonomyTermId: terms.a.taxonomyTermId,
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });
});
