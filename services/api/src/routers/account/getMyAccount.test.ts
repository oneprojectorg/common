import { invalidate } from '@op/cache';
import { setUserLocale } from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db, eq, sql } from '@op/db/client';
import { users } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createGatingCallers } from '../../test/helpers/gating/callers';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

// Open procedure: every tier is admitted past the gate; what each tier
// resolves to is covered separately below.

describeAccessTierGating('account.getMyAccount', {
  noJwt: accessTierGatingCell(
    'admits no-JWT past the tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectPassesAccessTierGate(caller.account.getMyAccount());
    },
  ),

  anonJwt: accessTierGatingCell(
    'admits anon-JWT past the tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectPassesAccessTierGate(caller.account.getMyAccount());
    },
  ),

  userJwt: accessTierGatingCell(
    'admits out-of-network user-JWT past the tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectPassesAccessTierGate(caller.account.getMyAccount());
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT past the tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(caller.account.getMyAccount());
    },
  ),
});

describe.concurrent('account.getMyAccount: resolution by tier', () => {
  it('resolves null for a no-JWT (public) caller', async ({
    onTestFinished,
  }) => {
    const callers = createGatingCallers(onTestFinished);
    const caller = await callers.noJwt();

    await expect(caller.account.getMyAccount()).resolves.toBeNull();
  });

  it('resolves the email-less account for an anonymous caller', async ({
    onTestFinished,
  }) => {
    const callers = createGatingCallers(onTestFinished);
    const caller = await callers.anonJwt();

    const account = await caller.account.getMyAccount();
    expect(account).not.toBeNull();
    expect(account?.authUserId).toBeDefined();
    expect(account?.email).toBeNull();
  });

  it('resolves the account for an authenticated user', async ({
    onTestFinished,
  }) => {
    const callers = createGatingCallers(onTestFinished);
    const caller = await callers.userJwt();

    const account = await caller.account.getMyAccount();
    expect(account).not.toBeNull();
    expect(account?.authUserId).toBeDefined();
  });

  it('reports no network membership for a phone-only account', async ({
    onTestFinished,
  }) => {
    // Membership reads an email against the allow list, and this account
    // holds no email to read.
    const callers = createGatingCallers(onTestFinished);
    const caller = await callers.phoneJwt();

    const account = await caller.account.getMyAccount();
    expect(account?.isNetworkMember).toBe(false);
  });

  it('resolves the phone in E.164 for a phone-only account', async ({
    onTestFinished,
  }) => {
    const callers = createGatingCallers(onTestFinished);
    const caller = await callers.phoneJwt();

    const account = await caller.account.getMyAccount();
    expect(account?.phone).toMatch(/^\+1500555\d{4}$/);
    expect(account?.email).toBeNull();
  });

  it('resolves a null phone for an email-only account', async ({
    onTestFinished,
  }) => {
    const callers = createGatingCallers(onTestFinished);
    const caller = await callers.networkJwt();

    const account = await caller.account.getMyAccount();
    expect(account?.phone).toBeNull();
  });

  it('serves the email from the JWT even when the cached users row is stale', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ grantAccess: true });
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const before = await caller.account.getMyAccount();
    if (!before) {
      throw new Error('account not resolved');
    }
    const { authUserId } = before;

    await db
      .update(users)
      .set({ email: `stale-${task.id}@example.test` })
      .where(eq(users.authUserId, authUserId));
    await invalidate({ type: 'user', params: [authUserId] });

    const after = await caller.account.getMyAccount();
    expect(after?.email).toBe(setup.userEmail);
  });

  it('exposes null before a locale is chosen and the stored locale after, past the user cache', async ({
    onTestFinished,
  }) => {
    const callers = createGatingCallers(onTestFinished);
    const caller = await callers.userJwt();

    const before = await caller.account.getMyAccount();
    const authUserId = before?.authUserId;
    if (!authUserId) {
      throw new Error('expected an account for the signed-in caller');
    }
    expect(before.locale).toBeNull();

    // The first call warmed the user cache; setUserLocale purges it. With no
    // REDIS_URL the cache is a passthrough here, so the purge is load-bearing
    // only where a cache backend is configured.
    await setUserLocale({ authUserId, locale: 'ar' });

    const after = await caller.account.getMyAccount();
    expect(after?.locale).toBe('ar');
  });

  it('serves null instead of a stored locale the platform no longer supports', async ({
    onTestFinished,
  }) => {
    const callers = createGatingCallers(onTestFinished);
    const caller = await callers.userJwt();

    const before = await caller.account.getMyAccount();
    const authUserId = before?.authUserId;
    if (!authUserId) {
      throw new Error('expected an account for the signed-in caller');
    }

    // setUserLocale refuses unsupported values, so write raw SQL to simulate
    // a value stored before a locale was dropped from SUPPORTED_LOCALES. The
    // write bypasses the service layer, so purge the user cache by hand or a
    // configured cache backend would keep serving the pre-write row.
    await db
      .update(users)
      .set({ locale: sql`'xx'` })
      .where(eq(users.authUserId, authUserId));
    await invalidate({ type: 'user', params: [authUserId] });

    const after = await caller.account.getMyAccount();
    expect(after).not.toBeNull();
    expect(after?.locale).toBeNull();
  });

  it('reports network membership for a network email', async ({
    onTestFinished,
  }) => {
    // Without this the case above would also pass if the field were always
    // false.
    const callers = createGatingCallers(onTestFinished);
    const caller = await callers.networkJwt();

    const account = await caller.account.getMyAccount();
    expect(account?.isNetworkMember).toBe(true);
  });
});
