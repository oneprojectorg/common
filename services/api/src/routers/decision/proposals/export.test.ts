import { TestDecisionsDataManager } from '@op/common/testing';
import { ProposalStatus } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectFailsAccessTierGate,
} from '../../../test/helpers/gating/decision';
import { createAuthenticatedCaller } from '../../../test/supabase-utils';

const currentPhaseScope = (instance: { currentStateId: string | null }) => {
  if (!instance.currentStateId) {
    throw new Error('Expected the instance to have a current phase');
  }
  return { type: 'phase' as const, phaseId: instance.currentStateId };
};

describeDecisionAccessTierGating('export', {
  noJwtNonPublic: accessTierGatingCell(
    'rejects no-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.noJwt();

      await expectFailsAccessTierGate(
        caller.decision.export({
          processInstanceId: instance.instance.id,
          scope: currentPhaseScope(instance.instance),
          format: 'csv',
        }),
        'none',
      );
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'rejects anon-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.anonJwt();

      await expectFailsAccessTierGate(
        caller.decision.export({
          processInstanceId: instance.instance.id,
          scope: currentPhaseScope(instance.instance),
          format: 'csv',
        }),
        'anon',
      );
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'rejects user-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.userJwt();

      await expectFailsAccessTierGate(
        caller.decision.export({
          processInstanceId: instance.instance.id,
          scope: currentPhaseScope(instance.instance),
          format: 'csv',
        }),
        'user',
      );
    },
  ),

  networkJwtNonPublic: accessTierGatingCell(
    'admits network-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.networkJwt(setup.userEmail);

      const result = await caller.decision.export({
        processInstanceId: instance.instance.id,
        scope: currentPhaseScope(instance.instance),
        format: 'csv',
      });

      expect(result.exportId).toBeDefined();
    },
  ),
});

describe.concurrent('export scope', () => {
  it('starts an export of the listed proposals and rejects an empty list', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const processInstanceId = setup.instance.instance.id;
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId,
      proposalData: { title: `Picked ${task.id}` },
      status: ProposalStatus.SUBMITTED,
    });
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.export({
      processInstanceId,
      scope: { type: 'proposals', proposalIds: [proposal.id] },
      format: 'csv',
    });
    expect(result.exportId).toBeDefined();

    await expect(
      caller.decision.export({
        processInstanceId,
        scope: { type: 'proposals', proposalIds: [] },
        format: 'csv',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('starts an export of the whole process', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.export({
      processInstanceId: setup.instance.instance.id,
      scope: { type: 'process' },
      format: 'csv',
    });

    expect(result.exportId).toBeDefined();
  });

  it('rejects a phase that is not a phase of the process', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.export({
        processInstanceId: setup.instance.instance.id,
        scope: { type: 'phase', phaseId: `not-a-phase-${task.id}` },
        format: 'csv',
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });
});
