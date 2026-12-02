import { TestProfileUserDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { EntityType, profiles } from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { appRouter } from '..';
import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../test/supabase-utils';
import { createCallerFactory } from '../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

describe.concurrent('profile.search input bounds', () => {
  it('rejects a limit above the page maximum', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { adminUser } = await testData.createProfile({
      type: EntityType.ORG,
      profileName: 'Search Limit Host',
      users: { admin: 1 },
    });
    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.profile.search({
        q: 'ab',
        limit: 10_000,
        types: [EntityType.INDIVIDUAL],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('succeeds without a limit, on the small-page default', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const user = await testData.createStandaloneUser();
    const { session } = await createIsolatedSession(user.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.profile.search({ q: 'ab', types: [EntityType.INDIVIDUAL] }),
    ).resolves.toBeDefined();
  });

  it("keeps responses with different limits out of each other's cache", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const [caller1User, user2] = await Promise.all([
      testData.createStandaloneUser(),
      testData.createStandaloneUser(),
    ]);
    const token = `cachekey${randomUUID().replace(/[^a-f]/g, '')}`;
    await Promise.all([
      db
        .update(profiles)
        .set({ name: `${token} one` })
        .where(eq(profiles.id, caller1User.userProfileId)),
      db
        .update(profiles)
        .set({ name: `${token} two` })
        .where(eq(profiles.id, user2.userProfileId)),
    ]);
    const { session } = await createIsolatedSession(caller1User.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const first = await caller.profile.search({
      q: token,
      limit: 1,
      types: [EntityType.INDIVIDUAL],
    });
    expect(first[0]?.results).toHaveLength(1);

    // A cache key without the limit would replay the one-row page here.
    const second = await caller.profile.search({
      q: token,
      limit: 2,
      types: [EntityType.INDIVIDUAL],
    });
    expect(second[0]?.results).toHaveLength(2);
  });
});

describeAccessTierGating('profile.search', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();
    await expectFailsAccessTierGate(caller.profile.search({ q: 'x' }), 'none');
  }),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.profile.search({ q: 'x' }),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.profile.search({ q: 'x' }),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(caller.profile.search({ q: 'x' }));
    },
  ),
});
