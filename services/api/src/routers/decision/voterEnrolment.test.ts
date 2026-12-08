import type { VoterEnrolmentRule } from '@op/common/client';
import { TestDecisionsDataManager } from '@op/common/testing';
import {
  createDecisionBoundary,
  ensureProposalCategoryTerms,
} from '@op/common/testing/data';
import { ProcessStatus, taxonomyTerms } from '@op/db/schema';
import { db, eq } from '@op/db/test';
import { describe, expect, it } from 'vitest';

import { appRouter } from '..';
import { createGatingCallers } from '../../test/helpers/gating/callers';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating/decision';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../test/supabase-utils';
import { createCallerFactory } from '../../trpcFactory';

// The geocode stub puts every address at a point inside the default test
// boundary ring, so no test reaches the real geocoder.
process.env.SMS_GEOCODE_STUB = '40.5,-73.5';

const createCaller = createCallerFactory(appRouter);

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

const ATTESTATION = 'I affirm that I meet the eligibility requirements.';

function buildEnrolmentSchema(enrolment?: VoterEnrolmentRule) {
  return {
    id: 'voter-enrolment-router-test',
    version: '1.0.0',
    name: 'Voter enrolment router test',
    description: 'A voting phase behind a self-attestation',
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
  };
}

async function seedEnrolmentDecision(
  testData: TestDecisionsDataManager,
  enrolment?: VoterEnrolmentRule,
) {
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    status: ProcessStatus.PUBLISHED,
    processSchema: buildEnrolmentSchema(enrolment),
  });
  const instanceId = setup.instance.instance.id;
  const instanceProfileId = setup.instance.instance.profileId;
  if (!instanceProfileId) {
    throw new Error('Instance has no profile');
  }
  await testData.advancePhase({
    instanceId,
    fromPhaseId: 'submission',
    toPhaseId: 'voting',
  });
  return { setup, instanceId, instanceProfileId };
}

async function seedLinkedDistrict({
  instanceProfileId,
  label,
  ring,
  onTestFinished,
}: {
  instanceProfileId: string;
  label: string;
  ring?: [number, number][];
  onTestFinished: (fn: () => Promise<void>) => void;
}) {
  const [term] = await ensureProposalCategoryTerms([label]);
  if (!term) {
    throw new Error('No category term seeded');
  }
  onTestFinished(async () => {
    await db
      .delete(taxonomyTerms)
      .where(eq(taxonomyTerms.id, term.taxonomyTermId));
  });
  return createDecisionBoundary({
    profileId: instanceProfileId,
    name: label,
    taxonomyTermId: term.taxonomyTermId,
    ...(ring ? { ring } : {}),
  });
}

describeDecisionAccessTierGating('affirmVoterEnrolment', {
  noJwtNonPublic: accessTierGatingCell(
    'rejects no-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { instanceId } = await seedEnrolmentDecision(testData, {
        attestation: ATTESTATION,
      });

      const caller = await callers.noJwt();

      await expectFailsAccessTierGate(
        caller.decision.affirmVoterEnrolment({
          processInstanceId: instanceId,
        }),
        'none',
      );
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'rejects anon-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { instanceId } = await seedEnrolmentDecision(testData, {
        attestation: ATTESTATION,
      });

      const caller = await callers.anonJwt();

      await expectFailsAccessTierGate(
        caller.decision.affirmVoterEnrolment({
          processInstanceId: instanceId,
        }),
        'anon',
      );
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'rejects user-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { instanceId } = await seedEnrolmentDecision(testData, {
        attestation: ATTESTATION,
      });

      const caller = await callers.userJwt();

      await expectFailsAccessTierGate(
        caller.decision.affirmVoterEnrolment({
          processInstanceId: instanceId,
        }),
        'user',
      );
    },
  ),

  networkJwtNonPublic: accessTierGatingCell(
    'admits network-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { setup, instanceId } = await seedEnrolmentDecision(testData, {
        attestation: ATTESTATION,
      });

      const caller = await callers.networkJwt(setup.userEmail);

      await expectPassesAccessTierGate(
        caller.decision.affirmVoterEnrolment({
          processInstanceId: instanceId,
        }),
      );
    },
  ),
});

describeDecisionAccessTierGating('resolveVoterEnrolmentAddress', {
  noJwtNonPublic: accessTierGatingCell(
    'rejects no-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { instanceId } = await seedEnrolmentDecision(testData, {
        attestation: ATTESTATION,
        boundary: true,
      });

      const caller = await callers.noJwt();

      await expectFailsAccessTierGate(
        caller.decision.resolveVoterEnrolmentAddress({
          processInstanceId: instanceId,
          address: '375 S High St, Columbus, OH 43215',
        }),
        'none',
      );
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'rejects anon-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { instanceId } = await seedEnrolmentDecision(testData, {
        attestation: ATTESTATION,
        boundary: true,
      });

      const caller = await callers.anonJwt();

      await expectFailsAccessTierGate(
        caller.decision.resolveVoterEnrolmentAddress({
          processInstanceId: instanceId,
          address: '375 S High St, Columbus, OH 43215',
        }),
        'anon',
      );
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'rejects user-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { instanceId } = await seedEnrolmentDecision(testData, {
        attestation: ATTESTATION,
        boundary: true,
      });

      const caller = await callers.userJwt();

      await expectFailsAccessTierGate(
        caller.decision.resolveVoterEnrolmentAddress({
          processInstanceId: instanceId,
          address: '375 S High St, Columbus, OH 43215',
        }),
        'user',
      );
    },
  ),

  networkJwtNonPublic: accessTierGatingCell(
    'admits network-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { setup, instanceId } = await seedEnrolmentDecision(testData, {
        attestation: ATTESTATION,
        boundary: true,
      });

      const caller = await callers.networkJwt(setup.userEmail);

      await expectPassesAccessTierGate(
        caller.decision.resolveVoterEnrolmentAddress({
          processInstanceId: instanceId,
          address: '375 S High St, Columbus, OH 43215',
        }),
      );
    },
  ),
});

describe.concurrent('affirmVoterEnrolment', () => {
  it('given an enrolment-gated voting phase, when a member affirms, then the voting status reports them enrolled', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId } = await seedEnrolmentDecision(testData, {
      attestation: ATTESTATION,
    });
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.affirmVoterEnrolment({
      processInstanceId: instanceId,
    });

    expect(result).toEqual({ status: 'enrolled' });
    const status = await caller.decision.getVotingStatus({
      processInstanceId: instanceId,
    });
    expect(status.enrolment).toMatchObject({ status: 'enrolled' });
  });

  it('given a voting phase with no enrolment rule, when a member affirms, then the request is refused', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId } = await seedEnrolmentDecision(testData);
    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.affirmVoterEnrolment({
        processInstanceId: instanceId,
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });

  it('given a network user with no access to the decision, when they affirm, then the service denies them', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId } = await seedEnrolmentDecision(testData, {
      attestation: ATTESTATION,
    });
    const callers = createGatingCallers(onTestFinished);
    const outsider = await callers.networkJwt();

    await expect(
      outsider.decision.affirmVoterEnrolment({
        processInstanceId: instanceId,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });
});

describe.concurrent('resolveVoterEnrolmentAddress', () => {
  it('given no districts to match, when a member gives their address, then the resolution is stored and they move on to the agreement', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId } = await seedEnrolmentDecision(testData, {
      attestation: ATTESTATION,
      boundary: true,
    });
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.resolveVoterEnrolmentAddress({
      processInstanceId: instanceId,
      address: '375 S High St, Columbus, OH 43215',
    });

    expect(result).toEqual({ status: 'resolved', boundary: null });
    const status = await caller.decision.getVotingStatus({
      processInstanceId: instanceId,
    });
    expect(status.enrolment).toMatchObject({ status: 'awaiting_agree' });
  });

  it('given a linked district containing the address, when a member gives it, then the result names the district', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, instanceProfileId } =
      await seedEnrolmentDecision(testData, {
        attestation: ATTESTATION,
        boundary: true,
      });
    const district = await seedLinkedDistrict({
      instanceProfileId,
      label: `District 5 ${task.id}`,
      onTestFinished,
    });
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.resolveVoterEnrolmentAddress({
      processInstanceId: instanceId,
      address: '375 S High St, Columbus, OH 43215',
    });

    expect(result).toEqual({
      status: 'resolved',
      boundary: { id: district.id, name: district.name },
    });
    const status = await caller.decision.getVotingStatus({
      processInstanceId: instanceId,
    });
    expect(status.enrolment).toMatchObject({ status: 'awaiting_agree' });
  });

  it('given the address falls outside every linked district, when a member gives it, then the result says outside and they still await an address', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, instanceProfileId } =
      await seedEnrolmentDecision(testData, {
        attestation: ATTESTATION,
        boundary: true,
      });
    await seedLinkedDistrict({
      instanceProfileId,
      label: `Far district ${task.id}`,
      ring: [
        [10, 10],
        [11, 10],
        [11, 11],
        [10, 11],
        [10, 10],
      ],
      onTestFinished,
    });
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.resolveVoterEnrolmentAddress({
      processInstanceId: instanceId,
      address: '375 S High St, Columbus, OH 43215',
    });

    expect(result).toEqual({ status: 'outside', boundary: null });
    const status = await caller.decision.getVotingStatus({
      processInstanceId: instanceId,
    });
    expect(status.enrolment).toMatchObject({ status: 'awaiting_address' });
  });

  it('given a network user with no access to the decision, when they give an address, then the service denies them', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId } = await seedEnrolmentDecision(testData, {
      attestation: ATTESTATION,
      boundary: true,
    });
    const callers = createGatingCallers(onTestFinished);
    const outsider = await callers.networkJwt();

    await expect(
      outsider.decision.resolveVoterEnrolmentAddress({
        processInstanceId: instanceId,
        address: '375 S High St, Columbus, OH 43215',
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });
});
