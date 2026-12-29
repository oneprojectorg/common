import { TestProjectsDataManager } from '@op/common/testing';
import { describe, expect, it } from 'vitest';

import { UnauthorizedError } from '../../utils';
import { createPost } from '../posts/createPost';
import { toggleLike } from './toggleLike';

describe.concurrent('toggleLike on a project post', () => {
  it('lets a walled-garden non-member like a project update and refuses a user outside the walled garden', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, insider, outsider] = await Promise.all([
      testData.createProject(),
      testData.createUser(),
      testData.createUser({ emailDomain: 'example.com' }),
    ]);
    const update = await createPost({
      content: 'A project update.',
      profileId: project.profileId,
      authUserId: steward.admin.id,
    });

    await expect(
      toggleLike({ user: insider, postId: update.id }),
    ).resolves.toMatchObject({ action: 'added' });
    await expect(
      toggleLike({ user: outsider, postId: update.id }),
    ).rejects.toThrow(UnauthorizedError);
  });
});
