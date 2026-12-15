import {
  addProfileRelationship,
  profileFollowedVerb,
  recordVerbActivity,
} from '@op/common';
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

import { appRouter } from '..';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../test/supabase-utils';
import { createCallerFactory } from '../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

describe('notifications.ownActivity', () => {
  it('lists the caller’s own follows and not another user’s', async ({
    task,
    onTestFinished,
  }) => {
    const userData = new TestProfileUserDataManager(task.id, onTestFinished);
    const [follower, bystander, followed] = await Promise.all([
      userData.createStandaloneUser(),
      userData.createStandaloneUser(),
      userData.createStandaloneUser(),
    ]);
    await addProfileRelationship({
      authUserId: follower.authUserId,
      targetProfileId: followed.userProfileId,
      relationshipType: ProfileRelationshipType.FOLLOWING,
    });
    const [relationship] = await db
      .select({ id: profileRelationships.id })
      .from(profileRelationships)
      .where(
        and(
          eq(profileRelationships.sourceProfileId, follower.userProfileId),
          eq(profileRelationships.targetProfileId, followed.userProfileId),
        ),
      );
    const recorded = await recordVerbActivity({
      definition: profileFollowedVerb,
      payload: {
        followerProfileId: follower.userProfileId,
        followedProfileId: followed.userProfileId,
        relationshipId: relationship!.id,
      },
      idempotencyKey: randomUUID(),
    });
    onTestFinished(async () => {
      await db
        .delete(activities)
        .where(eq(activities.id, recorded!.activity.id));
    });
    const [followedProfile] = await db
      .select({ name: profiles.name, slug: profiles.slug })
      .from(profiles)
      .where(eq(profiles.id, followed.userProfileId));

    const followerCaller = await createAuthenticatedCaller(follower.email);
    const bystanderCaller = await createAuthenticatedCaller(bystander.email);

    expect(await followerCaller.notifications.ownActivity({})).toEqual({
      items: [
        {
          id: recorded!.activity.id,
          verb: 'profile/followed',
          title: followedProfile!.name,
          context: null,
          href: `/profile/${followedProfile!.slug}`,
          createdAt: recorded!.activity.createdAt,
        },
      ],
      next: null,
    });
    expect(await bystanderCaller.notifications.ownActivity({})).toEqual({
      items: [],
      next: null,
    });
  });
});
