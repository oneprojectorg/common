import { TestDecisionsDataManager } from '@op/common/testing';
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
});
