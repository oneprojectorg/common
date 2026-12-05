import { TestProfileUserDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { EntityType, authUsers } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { describe, expect, it } from 'vitest';

import { listProfiles } from './listProfiles';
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

describe.concurrent('listProfiles', () => {
  it('never returns a phase profile', async ({ task, onTestFinished }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const [{ profile: org }, { profile: phase }] = await Promise.all([
      testData.createProfile({ type: EntityType.ORG, users: { admin: 0 } }),
      testData.createProfile({ type: EntityType.PHASE, users: { admin: 0 } }),
    ]);

    const [asked, unfiltered] = await Promise.all([
      listProfiles({ types: [EntityType.PHASE, EntityType.ORG], limit: 200 }),
      listProfiles({ orderBy: 'createdAt', limit: 200 }),
    ]);

    for (const { items } of [asked, unfiltered]) {
      const ids = items.map((profile) => profile.id);
      // The org proves this test's profiles are within the page.
      expect(ids).toContain(org.id);
      expect(ids).not.toContain(phase.id);
    }
  });

  it("never returns an unclaimed account's profile", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile: org, adminUsers } = await testData.createProfile({
      type: EntityType.ORG,
    });
    const member = adminUsers[0]!;

    const marked = await updateUserProfile({
      user: asAuthUser(member.authUserId),
      input: { name: `Unclaimed ${task.id}` },
    });
    await markUnclaimed(member.authUserId);
    const anonymousId = marked.profile?.id;

    const { items } = await listProfiles({ orderBy: 'createdAt', limit: 200 });

    const ids = items.map((profile) => profile.id);
    // The org proves this test's profiles are within the page.
    expect(ids).toContain(org.id);
    expect(ids).not.toContain(anonymousId);
  });
});
