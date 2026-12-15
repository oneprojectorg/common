import { TestProfileUserDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import {
  ProfileRelationshipType,
  activities,
  profileRelationships,
  profiles,
} from '@op/db/schema';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  addRelationship,
  removeRelationship,
} from '../profile/profileRelationships';
import { listOwnActivity } from './listOwnActivity';
import { recordVerbActivity } from './recordActivity';
import { profileFollowedVerb } from './recordProfileFollowActivity';

const seedFollows = async (
  task: { id: string },
  onFinished: (fn: () => void | Promise<void>) => void,
) => {
  const userData = new TestProfileUserDataManager(task.id, onFinished);
  const [follower, other, first, second] = await Promise.all([
    userData.createStandaloneUser(),
    userData.createStandaloneUser(),
    userData.createStandaloneUser(),
    userData.createStandaloneUser(),
  ]);
  const activityIds: string[] = [];
  onFinished(async () => {
    for (const id of activityIds) {
      await db.delete(activities).where(eq(activities.id, id));
    }
  });

  const follow = async (
    user: { authUserId: string; userProfileId: string },
    followed: { userProfileId: string },
  ) => {
    await addRelationship({
      authUserId: user.authUserId,
      targetProfileId: followed.userProfileId,
      relationshipType: ProfileRelationshipType.FOLLOWING,
    });
    const [relationship] = await db
      .select({ id: profileRelationships.id })
      .from(profileRelationships)
      .where(
        and(
          eq(profileRelationships.sourceProfileId, user.userProfileId),
          eq(profileRelationships.targetProfileId, followed.userProfileId),
        ),
      );
    const recorded = await recordVerbActivity({
      definition: profileFollowedVerb,
      payload: {
        followerProfileId: user.userProfileId,
        followedProfileId: followed.userProfileId,
        relationshipId: relationship!.id,
      },
      idempotencyKey: randomUUID(),
    });
    activityIds.push(recorded!.activity.id);
  };

  return { follower, other, first, second, follow };
};

describe('listOwnActivity', () => {
  it('lists the profile’s own follows newest first, with the followed profile as it is now', async ({
    task,
    onTestFinished: onFinished,
  }) => {
    const { follower, other, first, second, follow } = await seedFollows(
      task,
      onFinished,
    );
    await follow(follower, first);
    await follow(follower, second);
    await follow(other, first);
    await db
      .update(profiles)
      .set({ name: 'Renamed Second' })
      .where(eq(profiles.id, second.userProfileId));

    const { items, next } = await listOwnActivity({
      profileId: follower.userProfileId,
    });

    const [firstProfile] = await db
      .select({ name: profiles.name, slug: profiles.slug })
      .from(profiles)
      .where(eq(profiles.id, first.userProfileId));

    expect(items.map(({ verb, title }) => ({ verb, title }))).toEqual([
      { verb: 'profile/followed', title: 'Renamed Second' },
      { verb: 'profile/followed', title: firstProfile!.name },
    ]);
    expect(items[1]?.href).toBe(`/profile/${firstProfile!.slug}`);
    expect(next).toBeNull();
  });

  it('drops a follow that was undone', async ({
    task,
    onTestFinished: onFinished,
  }) => {
    const { follower, first, second, follow } = await seedFollows(
      task,
      onFinished,
    );
    await follow(follower, first);
    await follow(follower, second);
    await removeRelationship({
      authUserId: follower.authUserId,
      targetProfileId: second.userProfileId,
      relationshipType: ProfileRelationshipType.FOLLOWING,
    });

    const { items } = await listOwnActivity({
      profileId: follower.userProfileId,
    });

    expect(items).toHaveLength(1);
  });

  it('pages through the activity with a cursor', async ({
    task,
    onTestFinished: onFinished,
  }) => {
    const { follower, first, second, follow } = await seedFollows(
      task,
      onFinished,
    );
    await follow(follower, first);
    await follow(follower, second);

    const firstPage = await listOwnActivity({
      profileId: follower.userProfileId,
      limit: 1,
    });
    const secondPage = await listOwnActivity({
      profileId: follower.userProfileId,
      limit: 1,
      cursor: firstPage.next,
    });

    expect(firstPage.items).toHaveLength(1);
    expect(secondPage.items).toHaveLength(1);
    expect(secondPage.items[0]?.id).not.toBe(firstPage.items[0]?.id);
    expect(secondPage.next).toBeNull();
  });
});
