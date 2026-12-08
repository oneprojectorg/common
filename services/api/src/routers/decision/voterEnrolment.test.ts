import type { VoterEnrolmentRule } from '@op/common/client';
import { TestDecisionsDataManager } from '@op/common/testing';
import { ProcessStatus } from '@op/db/schema';
import { describe, expect, it, vi } from 'vitest';

import { appRouter } from '..';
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
  await testData.advancePhase({
    instanceId,
    fromPhaseId: 'submission',
    toPhaseId: 'voting',
  });
  return { setup, instanceId };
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
});

describe.concurrent('resolveVoterEnrolmentAddress', () => {
  it('given a stubbed geocoder, when a member gives their address, then the resolution is stored and they move on to the agreement', async ({
    task,
    onTestFinished,
  }) => {
    vi.stubEnv('SMS_GEOCODE_STUB', '40.5,-73.5');
    onTestFinished(() => {
      vi.unstubAllEnvs();
      return Promise.resolve();
    });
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
});
