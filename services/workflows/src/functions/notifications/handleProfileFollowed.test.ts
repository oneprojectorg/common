import { InngestTestEngine } from '@inngest/test';
import {
  getNotificationChannels,
  getNotificationChannelsForSource,
  listNotifications,
  removeProfileRelationship,
} from '@op/common';
import {
  TestOrganizationDataManager,
  TestProfileUserDataManager,
} from '@op/common/testing';
import { db } from '@op/db/client';
import {
  activities,
  eventOutbox,
  notifications,
  profiles,
} from '@op/db/schema';
import { Events } from '@op/events';
import { realtime } from '@op/realtime/server';
import { and, asc, eq, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import { followProfile } from '../../../testing/profileFollowed';
import { handleProfileFollowed } from './handleProfileFollowed';

type FollowedEvent = Awaited<ReturnType<typeof followProfile>>;

const run = (event: FollowedEvent) =>
  new InngestTestEngine({ function: handleProfileFollowed }).execute({
    events: [event],
  });

const rowsFor = (authUserId: string) =>
  db
    .select({
      actorId: activities.actorId,
      category: notifications.category,
      snapshot: activities.snapshot,
    })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(eq(notifications.authUserId, authUserId));

const getSlug = async (profileId: string) => {
  const [profile] = await db
    .select({ slug: profiles.slug })
    .from(profiles)
    .where(eq(profiles.id, profileId));
  return profile?.slug;
};

describe.concurrent('handleProfileFollowed', () => {
  it('tells a person who followed them', async ({ task, onTestFinished }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const follower = await testData.createStandaloneUser();
    const followed = await testData.createStandaloneUser();
    const event = await followProfile({
      authUserId: follower.authUserId,
      followedProfileId: followed.userProfileId,
      onTestFinished,
    });

    const { result } = await run(event);

    expect(result).toEqual({ message: '1 follow notification(s) recorded' });
    expect(await rowsFor(followed.authUserId)).toEqual([
      {
        actorId: follower.userProfileId,
        category: 'thingsYouFollow',
        snapshot: {
          followerName: expect.any(String),
          followerSlug: await getSlug(follower.userProfileId),
          followedOrgName: null,
        },
      },
    ]);
    expect(await rowsFor(follower.authUserId)).toEqual([]);
  });

  it('tells the admins of an org who followed it', async ({
    task,
    onTestFinished,
  }) => {
    const orgData = new TestOrganizationDataManager(task.id, onTestFinished);
    const {
      organizationProfile,
      adminUser,
      memberUsers: [member],
    } = await orgData.createOrganization({ users: { admin: 1, member: 1 } });
    const userData = new TestProfileUserDataManager(task.id, onTestFinished);
    const follower = await userData.createStandaloneUser();
    const event = await followProfile({
      authUserId: follower.authUserId,
      followedProfileId: organizationProfile.id,
      onTestFinished,
    });

    await run(event);

    expect(await rowsFor(adminUser.authUserId)).toEqual([
      {
        actorId: follower.userProfileId,
        category: 'thingsYouFollow',
        snapshot: {
          followerName: expect.any(String),
          followerSlug: await getSlug(follower.userProfileId),
          followedOrgName: organizationProfile.name,
        },
      },
    ]);
    if (!member) {
      throw new Error('Seed failed: no org member');
    }
    expect(await rowsFor(member.authUserId)).toEqual([]);
  });

  it('records a follow from an event sent before the event carried the relationship id', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const follower = await testData.createStandaloneUser();
    const followed = await testData.createStandaloneUser();
    const {
      data: { relationshipId: _relationshipId, ...data },
      ...event
    } = await followProfile({
      authUserId: follower.authUserId,
      followedProfileId: followed.userProfileId,
      onTestFinished,
    });

    const { result } = await run({ ...event, data });

    expect(result).toEqual({ message: '1 follow notification(s) recorded' });
    expect(await rowsFor(followed.authUserId)).toHaveLength(1);
  });

  it('writes the notification once when the event runs twice', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const follower = await testData.createStandaloneUser();
    const followed = await testData.createStandaloneUser();
    const event = await followProfile({
      authUserId: follower.authUserId,
      followedProfileId: followed.userProfileId,
      onTestFinished,
    });

    await run(event);
    const { result } = await run(event);

    expect(result).toEqual({ message: '0 follow notification(s) recorded' });
    expect(await rowsFor(followed.authUserId)).toHaveLength(1);
  });

  it('tells nobody when an admin follows their own org', async ({
    task,
    onTestFinished,
  }) => {
    const orgData = new TestOrganizationDataManager(task.id, onTestFinished);
    const { organizationProfile, adminUser } = await orgData.createOrganization(
      { users: { admin: 1 } },
    );
    const event = await followProfile({
      authUserId: adminUser.authUserId,
      followedProfileId: organizationProfile.id,
      onTestFinished,
    });

    const { result } = await run(event);

    expect(result).toEqual({ message: '0 follow notification(s) recorded' });
    expect(await rowsFor(adminUser.authUserId)).toEqual([]);
  });

  it('hides the notification once the follower unfollows', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const follower = await testData.createStandaloneUser();
    const followed = await testData.createStandaloneUser();
    const event = await followProfile({
      authUserId: follower.authUserId,
      followedProfileId: followed.userProfileId,
      onTestFinished,
    });
    await run(event);
    expect(
      (await listNotifications({ authUserId: followed.authUserId })).items,
    ).toHaveLength(1);

    await removeProfileRelationship({
      targetProfileId: followed.userProfileId,
      relationshipType: 'following',
      authUserId: follower.authUserId,
    });

    expect(
      (await listNotifications({ authUserId: followed.authUserId })).items,
    ).toEqual([]);
  });

  it('records one follow when the relay runs after a follow, an unfollow and a follow', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const follower = await testData.createStandaloneUser();
    const followed = await testData.createStandaloneUser();
    const target = {
      authUserId: follower.authUserId,
      followedProfileId: followed.userProfileId,
      onTestFinished,
    };
    await followProfile(target);
    await removeProfileRelationship({
      targetProfileId: followed.userProfileId,
      relationshipType: 'following',
      authUserId: follower.authUserId,
    });
    await followProfile(target);
    const outboxRows = await db
      .select()
      .from(eventOutbox)
      .where(
        and(
          eq(eventOutbox.eventName, Events.profileFollowed.name),
          sql`${eventOutbox.payload}->>'followedProfileId' = ${followed.userProfileId}`,
        ),
      )
      .orderBy(asc(eventOutbox.createdAt));
    expect(outboxRows).toHaveLength(2);

    for (const row of outboxRows) {
      await run({
        id: row.id,
        name: Events.profileFollowed.name,
        data: Events.profileFollowed.schema.parse(row.payload),
      });
    }

    expect(await rowsFor(followed.authUserId)).toHaveLength(1);
  });
});

describe('handleProfileFollowed realtime', () => {
  it("names the followed person's bell when the follow is undone", async ({
    task,
    onTestFinished,
  }) => {
    vi.stubEnv('REALTIME_CHANNEL_SECRET', 'test-channel-secret');
    const publishMany = vi
      .spyOn(realtime, 'publishMany')
      .mockResolvedValue(undefined);
    onTestFinished(() => {
      publishMany.mockRestore();
      vi.unstubAllEnvs();
    });
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const follower = await testData.createStandaloneUser();
    const followed = await testData.createStandaloneUser();
    const event = await followProfile({
      authUserId: follower.authUserId,
      followedProfileId: followed.userProfileId,
      onTestFinished,
    });
    await run(event);

    const { removedIds } = await removeProfileRelationship({
      targetProfileId: followed.userProfileId,
      relationshipType: 'following',
      authUserId: follower.authUserId,
    });

    expect(
      await getNotificationChannelsForSource({
        type: 'profileFollow',
        ids: removedIds,
      }),
    ).toEqual(getNotificationChannels({ authUserIds: [followed.authUserId] }));
  });
});
