import { TestProfileUserDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { EntityType, authUsers } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { describe, expect, it } from 'vitest';

import { NotFoundError } from '../../utils';
import { getProfile } from './getProfile';
import { updateUserProfile } from './updateUserProfile';

const asAuthUser = (authUserId: string): User => ({
  id: authUserId,
  app_metadata: {},
  user_metadata: {},
  aud: 'authenticated',
  created_at: new Date().toISOString(),
});

// An unclaimed visitor exists only through Supabase's anonymous sign-in, so
// the test sets the auth flag directly.
const markUnclaimed = async (authUserId: string) => {
  await db
    .update(authUsers)
    .set({ isAnonymous: true })
    .where(eq(authUsers.id, authUserId));
};

describe.concurrent('getProfile', () => {
  it('resolves a profile by its slug', async ({ task, onTestFinished }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile } = await testData.createProfile({
      type: EntityType.ORG,
    });

    const result = await getProfile({ slug: profile.slug });

    expect(result.id).toBe(profile.id);
  });

  it('treats a phase profile slug as not found', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile } = await testData.createProfile({
      type: EntityType.PHASE,
    });

    await expect(getProfile({ slug: profile.slug })).rejects.toThrow(
      NotFoundError,
    );
  });

  it("hides an unclaimed account's profile from everyone but its owner", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { adminUsers } = await testData.createProfile({
      type: EntityType.ORG,
      users: { admin: 2 },
    });
    const owner = adminUsers[0]!;
    const other = adminUsers[1]!;

    const marked = await updateUserProfile({
      user: asAuthUser(owner.authUserId),
      input: { name: `Unclaimed ${task.id}` },
    });
    await markUnclaimed(owner.authUserId);
    const slug = marked.profile?.slug;
    if (!slug) {
      throw new Error('Marked profile has no slug');
    }

    await expect(getProfile({ slug })).rejects.toThrow(NotFoundError);
    await expect(
      getProfile({ slug, user: asAuthUser(other.authUserId) }),
    ).rejects.toThrow(NotFoundError);

    const own = await getProfile({
      slug,
      user: asAuthUser(owner.authUserId),
    });
    expect(own.id).toBe(marked.profile?.id);
  });
});
