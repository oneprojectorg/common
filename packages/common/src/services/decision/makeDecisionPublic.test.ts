import { TestDecisionsDataManager } from '@op/common/testing';
import { ProcessStatus } from '@op/db/schema';
import { checkPermission } from 'access-zones';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { getProfileAccessRoles } from '../access';
import { makeDecisionPublic } from './makeDecisionPublic';
import { decisionPermission } from './permissions';

describe.concurrent('makeDecisionPublic', () => {
  it('narrows what a signed-in visitor may do when the public grant narrows', async ({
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
    const profileId = setup.instance.profileId;
    const visitor = { id: randomUUID() };
    const visitorMayVote = async () =>
      checkPermission(
        { decisions: decisionPermission.VOTE },
        await getProfileAccessRoles({ user: visitor, profileId }),
      );

    await makeDecisionPublic({
      instanceId,
      permissions: { submitProposals: true, vote: true },
    });
    const mayVoteBefore = await visitorMayVote();
    await makeDecisionPublic({
      instanceId,
      permissions: { submitProposals: true, vote: false },
    });

    expect(mayVoteBefore).toBe(true);
    expect(await visitorMayVote()).toBe(false);
  });
});
