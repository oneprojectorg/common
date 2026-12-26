import { getCurrentProfileId } from '@op/common';
import { TestProjectsDataManager } from '@op/common/testing';
import { and, db, eq } from '@op/db/client';
import {
  ProfileRelationshipType,
  profileRelationships,
  profiles,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

const callerFor = (user: User) => {
  if (!user.email) {
    throw new Error(`User ${user.id} has no email`);
  }
  return createAuthenticatedCaller(user.email);
};

const input = () => ({ projectId: randomUUID() });

/** Makes `sourceProfileId` follow the project under `name`, and undoes it after the test. */
const follow = async ({
  sourceProfileId,
  projectProfileId,
  name,
  pending = false,
  onTestFinished,
}: {
  sourceProfileId: string;
  projectProfileId: string;
  name: string;
  pending?: boolean;
  onTestFinished: OnTestFinished;
}) => {
  await db
    .update(profiles)
    .set({ name })
    .where(eq(profiles.id, sourceProfileId));
  await db.insert(profileRelationships).values({
    sourceProfileId,
    targetProfileId: projectProfileId,
    relationshipType: ProfileRelationshipType.FOLLOWING,
    pending,
  });
  onTestFinished(async () => {
    await db
      .delete(profileRelationships)
      .where(
        and(
          eq(profileRelationships.sourceProfileId, sourceProfileId),
          eq(profileRelationships.targetProfileId, projectProfileId),
        ),
      );
  });
};

describeAccessTierGating('projects.listFollowers', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(
        caller.projects.listFollowers(input()),
        'none',
      );
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.projects.listFollowers(input()),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.projects.listFollowers(input()),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(caller.projects.listFollowers(input()));
    },
  ),
});

describe.concurrent('projects.listFollowers', () => {
  it('pages through people and organizations, the caller first, then by name', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [
      { project },
      viewer,
      firstPerson,
      secondPerson,
      organization,
      secondOrganization,
    ] = await Promise.all([
      testData.createProject(),
      testData.createUser(),
      testData.createUser(),
      testData.createUser(),
      testData.createStewardOrganization(),
      testData.createStewardOrganization(),
    ]);
    const [viewerProfileId, firstPersonProfileId, secondPersonProfileId] =
      await Promise.all([
        getCurrentProfileId(viewer.id),
        getCurrentProfileId(firstPerson.id),
        getCurrentProfileId(secondPerson.id),
      ]);
    const followers = [
      { sourceProfileId: viewerProfileId, name: `Zed ${task.id}` },
      { sourceProfileId: secondPersonProfileId, name: `Cora ${task.id}` },
      { sourceProfileId: organization.profileId, name: `Beta ${task.id}` },
      { sourceProfileId: firstPersonProfileId, name: `Ada ${task.id}` },
      { sourceProfileId: secondOrganization.profileId, name: `Dee ${task.id}` },
    ];
    for (const follower of followers) {
      await follow({
        ...follower,
        projectProfileId: project.profileId,
        onTestFinished,
      });
    }

    const caller = await callerFor(viewer);
    const firstPage = await caller.projects.listFollowers({
      projectId: project.id,
      limit: 2,
    });
    const secondPage = await caller.projects.listFollowers({
      projectId: project.id,
      limit: 2,
      cursor: firstPage.next,
    });
    const thirdPage = await caller.projects.listFollowers({
      projectId: project.id,
      limit: 2,
      cursor: secondPage.next,
    });

    expect(
      [firstPage, secondPage, thirdPage].map(({ items }) =>
        items.map(({ id, type }) => ({ id, type })),
      ),
    ).toEqual([
      [
        { id: viewerProfileId, type: 'individual' },
        { id: firstPersonProfileId, type: 'individual' },
      ],
      [
        { id: organization.profileId, type: 'org' },
        { id: secondPersonProfileId, type: 'individual' },
      ],
      [{ id: secondOrganization.profileId, type: 'org' }],
    ]);
    expect(thirdPage.next).toBeNull();
    expect(
      [firstPage, secondPage, thirdPage].map(({ total }) => total),
    ).toEqual([5, 5, 5]);
  });

  it('leaves out a pending follow and counts only the others', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project }, reader, follower, pendingFollower] = await Promise.all([
      testData.createProject(),
      testData.createUser(),
      testData.createUser(),
      testData.createUser(),
    ]);
    const [followerProfileId, pendingProfileId] = await Promise.all([
      getCurrentProfileId(follower.id),
      getCurrentProfileId(pendingFollower.id),
    ]);
    await follow({
      sourceProfileId: followerProfileId,
      projectProfileId: project.profileId,
      name: `Ada ${task.id}`,
      onTestFinished,
    });
    await follow({
      sourceProfileId: pendingProfileId,
      projectProfileId: project.profileId,
      name: `Bea ${task.id}`,
      pending: true,
      onTestFinished,
    });

    const caller = await callerFor(reader);
    const page = await caller.projects.listFollowers({ projectId: project.id });

    expect(page).toMatchObject({
      items: [{ id: followerProfileId }],
      next: null,
      total: 1,
    });
  });

  it('refuses a project that does not exist', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const caller = await callerFor(await testData.createUser());

    await expect(caller.projects.listFollowers(input())).rejects.toMatchObject({
      cause: { statusCode: 404 },
    });
  });
});
