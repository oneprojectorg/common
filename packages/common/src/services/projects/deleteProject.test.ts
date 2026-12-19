import { TestProjectsDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { posts, postsToProfiles } from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { ConflictError, NotFoundError, UnauthorizedError } from '../../utils';
import { deleteProject } from './deleteProject';
import { setProjectStatus } from './setProjectStatus';

/** Writes a post on the project, as an update or as a reply to `parentPostId`. */
const insertProjectPost = async ({
  profileId,
  parentPostId,
}: {
  profileId: string;
  parentPostId?: string;
}) => {
  const [post] = await db
    .insert(posts)
    .values({
      content: 'An update',
      parentPostId,
      rootPostId: parentPostId,
      rootProfileId: profileId,
    })
    .returning({ id: posts.id });
  if (!post) {
    throw new Error('The post was not written');
  }
  await db.insert(postsToProfiles).values({ postId: post.id, profileId });

  return post;
};

describe.concurrent('deleteProject', () => {
  it('deletes the project with its profile', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const {
      project,
      steward: { admin: creator },
    } = await testData.createProject({
      data: { location: { lat: 1, lng: 2 } },
    });

    await expect(
      deleteProject({ user: creator, projectId: project.id }),
    ).resolves.toEqual({ id: project.id, profileId: project.profileId });

    const [projectRow, profileRow, members, locationLink, locationRow] =
      await Promise.all([
        db.query.projects.findFirst({ where: { id: project.id } }),
        db.query.profiles.findFirst({ where: { id: project.profileId } }),
        db.query.profileUsers.findMany({
          where: { profileId: project.profileId },
        }),
        db.query.profilesLocations.findFirst({
          where: { profileId: project.profileId },
        }),
        db.query.locations.findFirst({
          where: { placeId: `project-location:${project.profileId}` },
        }),
      ]);
    expect(projectRow).toBeUndefined();
    expect(profileRow).toBeUndefined();
    expect(members).toEqual([]);
    expect(locationLink).toBeUndefined();
    expect(locationRow).toBeUndefined();

    const stewardRows = await db.query.profileStewards.findMany({
      where: { profileId: project.profileId },
    });
    expect(stewardRows).toEqual([]);
  });

  it('refuses a project that has an update, and keeps it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const {
      project,
      steward: { admin: creator },
    } = await testData.createProject();
    await insertProjectPost({ profileId: project.profileId });

    await expect(
      deleteProject({ user: creator, projectId: project.id }),
    ).rejects.toThrow(ConflictError);

    const projectRow = await db.query.projects.findFirst({
      where: { id: project.id },
    });
    expect(projectRow).toBeDefined();
  });

  it('deletes a project whose only update was deleted, next to a status change without an update', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const {
      project,
      steward: { admin: creator },
    } = await testData.createProject();
    const update = await insertProjectPost({ profileId: project.profileId });
    await insertProjectPost({
      profileId: project.profileId,
      parentPostId: update.id,
    });
    await db.delete(posts).where(eq(posts.id, update.id));
    await setProjectStatus({
      user: creator,
      projectId: project.id,
      status: 'in_progress',
    });

    await expect(
      deleteProject({ user: creator, projectId: project.id }),
    ).resolves.toEqual({ id: project.id, profileId: project.profileId });
  });

  it('denies a Member of the steward organization, a direct reader and an Admin of another organization', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, otherOrganization] = await Promise.all([
      testData.createProject(),
      testData.createStewardOrganization(),
    ]);
    const reader = await testData.addDirectMember({ project, role: 'Member' });

    for (const user of [steward.member, reader, otherOrganization.admin]) {
      await expect(
        deleteProject({ user, projectId: project.id }),
      ).rejects.toThrow(UnauthorizedError);
    }

    const projectRow = await db.query.projects.findFirst({
      where: { id: project.id },
    });
    expect(projectRow).toBeDefined();
  });

  it('lets an Admin of a second steward organization delete the project', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project } = await testData.createProject();
    const secondSteward = await testData.addSteward({ project });

    await expect(
      deleteProject({ user: secondSteward.admin, projectId: project.id }),
    ).resolves.toEqual({ id: project.id, profileId: project.profileId });
  });

  it('treats an unknown project id as not found', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const user = await testData.createUser();

    await expect(
      deleteProject({ user, projectId: randomUUID() }),
    ).rejects.toThrow(NotFoundError);
  });
});
