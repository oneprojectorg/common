import { TestProfileUserDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { EntityType, authUsers } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { searchProfiles } from './searchProfiles';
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

describe.concurrent('searchProfiles', () => {
  it('never returns a phase profile, even when asked for', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    // The org proves the word is searchable.
    const word = `phasesearch${randomUUID().replace(/[^a-f]/g, '')}`;
    const [{ profile: org }, { profile: phase }] = await Promise.all([
      testData.createProfile({
        type: EntityType.ORG,
        profileName: word,
        users: { admin: 0 },
      }),
      testData.createProfile({
        type: EntityType.PHASE,
        profileName: word,
        users: { admin: 0 },
      }),
    ]);

    const groups = await searchProfiles({
      query: word,
      types: [EntityType.PHASE, EntityType.ORG],
    });

    expect(groups.map((group) => group.type)).toEqual([EntityType.ORG]);
    const ids = groups.flatMap((group) =>
      group.results.map((result) => result.id),
    );
    expect(ids).toContain(org.id);
    expect(ids).not.toContain(phase.id);
  });

  it("never returns an unclaimed account's profile", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    const word = `anonsearch${randomUUID().replace(/[^a-f]/g, '')}`;
    const { adminUsers } = await testData.createProfile({
      type: EntityType.ORG,
      users: { admin: 2 },
    });
    const hidden = adminUsers[0]!;
    const visible = adminUsers[1]!;

    // Same searchable name on both; only the claimed member may come back.
    const [marked, named] = await Promise.all([
      updateUserProfile({
        user: asAuthUser(hidden.authUserId),
        input: { name: word },
      }),
      updateUserProfile({
        user: asAuthUser(visible.authUserId),
        input: { name: word },
      }),
    ]);
    await markUnclaimed(hidden.authUserId);

    const groups = await searchProfiles({
      query: word,
      types: [EntityType.INDIVIDUAL],
    });

    const ids = groups.flatMap((group) =>
      group.results.map((result) => result.id),
    );
    expect(ids).toContain(named.profile?.id);
    expect(ids).not.toContain(marked.profile?.id);
  });
});
