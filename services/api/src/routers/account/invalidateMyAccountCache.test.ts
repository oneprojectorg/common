import { TestDecisionsDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { users } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

describeAccessTierGating('account.invalidateMyAccountCache', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();

    await expectFailsAccessTierGate(
      caller.account.invalidateMyAccountCache(),
      'none',
    );
  }),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();

      await expectFailsAccessTierGate(
        caller.account.invalidateMyAccountCache(),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'admits an out-of-network account holder',
    async ({ callers }) => {
      const caller = await callers.userJwt();

      await expectPassesAccessTierGate(
        caller.account.invalidateMyAccountCache(),
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits an in-network account holder',
    async ({ callers }) => {
      const caller = await callers.networkJwt();

      await expectPassesAccessTierGate(
        caller.account.invalidateMyAccountCache(),
      );
    },
  ),
});

describe.concurrent('invalidateMyAccountCache', () => {
  it('busts the cached user so getMyAccount serves a trigger-written email', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ grantAccess: true });
    const caller = await createAuthenticatedCaller(setup.userEmail);

    // Warm the type:'user' cache, then write the mirror column directly.
    // Mirrors what the sync_user_email trigger writes after a GoTrue email
    // change, which no service call performs.
    const before = await caller.account.getMyAccount();
    expect(before?.authUserId).toBeDefined();

    const newEmail = `changed-${task.id}@example.test`;
    await db
      .update(users)
      .set({ email: newEmail })
      .where(eq(users.authUserId, before?.authUserId ?? ''));

    await caller.account.invalidateMyAccountCache();

    const after = await caller.account.getMyAccount();
    expect(after?.email).toBe(newEmail);
  });
});
