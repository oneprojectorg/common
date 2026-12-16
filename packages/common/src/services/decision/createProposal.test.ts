import {
  TestDecisionsDataManager,
  completeDecisionDuring,
} from '@op/common/testing';
import { db } from '@op/db/client';
import { ProcessStatus } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { ValidationError } from '../../utils';
import { createProposal } from './createProposal';

describe.concurrent('createProposal on a closed decision', () => {
  it('given a completed decision, when a member creates a proposal, then the write is rejected', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.COMPLETED,
    });

    await expect(
      createProposal({
        data: {
          processInstanceId: setup.instance.instance.id,
          proposalData: { title: 'Too late' },
        },
        user: setup.user,
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('given the decision completes while a create waits on it, then the create is rejected and no proposal lands', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
    });
    const instanceId = setup.instance.instance.id;

    const result = await completeDecisionDuring({
      instanceId,
      write: () =>
        createProposal({
          data: {
            processInstanceId: instanceId,
            proposalData: { title: 'Raced the sweep' },
          },
          user: setup.user,
        }),
    });

    expect(result).toMatchObject({
      status: 'rejected',
      reason: expect.any(ValidationError),
    });
    await expect(
      db.query.proposals.findMany({
        where: { processInstanceId: instanceId },
        columns: { id: true },
      }),
    ).resolves.toEqual([]);
  });
});
