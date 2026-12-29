import {
  TestProfileUserDataManager,
  TestProjectsDataManager,
} from '@op/common/testing';
import { mockCapture } from '@op/common/testing/mocks/posthog';
import { EntityType } from '@op/db/schema';
import { describe, expect, it, vi } from 'vitest';

import { createAuthenticatedCaller } from '../../test/supabase-utils';

const projectUpdateEventsFor = (profileId: string) =>
  mockCapture.mock.calls.filter(
    ([event]) =>
      event?.event === 'project_update_posted' &&
      event.properties?.profile_id === profileId,
  );

describe.concurrent('project update analytics', () => {
  it('sends project_update_posted for a top-level update and not for a reply', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const creator = steward.admin;
    const caller = await createAuthenticatedCaller(creator.email ?? '');

    const update = await caller.posts.createPost({
      content: 'First project update.',
      profileId: project.profileId,
    });
    await vi.waitFor(() =>
      expect(mockCapture).toHaveBeenCalledWith({
        distinctId: creator.id,
        event: 'project_update_posted',
        properties: {
          project_id: project.id,
          profile_id: project.profileId,
          post_id: update.id,
          author_profile_id: steward.profileId,
          attachment_count: 0,
        },
      }),
    );

    const reply = await caller.posts.createPost({
      content: 'A reply.',
      parentPostId: update.id,
    });
    const replyEvents = mockCapture.mock.calls.filter(
      ([event]) =>
        event?.event === 'project_update_posted' &&
        event.properties?.post_id === reply.id,
    );
    expect(replyEvents).toEqual([]);
    expect(projectUpdateEventsFor(project.profileId)).toHaveLength(1);
  });

  it('sends no project_update_posted for a post on an organization', async ({
    task,
    onTestFinished,
  }) => {
    const profiles = new TestProfileUserDataManager(task.id, onTestFinished);
    const projects = new TestProjectsDataManager(task.id, onTestFinished);
    const [
      { profile, adminUser },
      {
        project,
        steward: { admin: creator },
      },
    ] = await Promise.all([
      profiles.createProfile({ type: EntityType.ORG, users: { admin: 1 } }),
      projects.createProject(),
    ]);
    const [organizationCaller, projectCaller] = await Promise.all([
      createAuthenticatedCaller(adminUser.email),
      createAuthenticatedCaller(creator.email ?? ''),
    ]);

    await organizationCaller.posts.createPost({
      content: 'Organization update.',
      profileId: profile.id,
    });
    // The event is sent in the background; a later project update whose event
    // arrives shows that the organization post's lookup had time to finish.
    await projectCaller.posts.createPost({
      content: 'Project update.',
      profileId: project.profileId,
    });
    await vi.waitFor(() =>
      expect(projectUpdateEventsFor(project.profileId)).toHaveLength(1),
    );

    expect(projectUpdateEventsFor(profile.id)).toEqual([]);
  });
});
