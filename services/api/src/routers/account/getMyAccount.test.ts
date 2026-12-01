import { invalidate } from '@op/cache';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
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
    // GoTrue stores the number without the leading `+`; the encoder restores
    // it so every client reads one format.
    const callers = createGatingCallers(onTestFinished);
    const caller = await callers.phoneJwt();

    const account = await caller.account.getMyAccount();
    expect(account?.phone).toMatch(/^\+1500555\d{4}$/);
    // GoTrue reports the missing email as '', which must read as null.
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

    // Make the two sources disagree. The sync_user_email trigger is the only
    // production writer of users.email and cannot be driven from here, so
    // write the mirror directly and purge the cache so it re-reads the wrong
    // row. The email must come from the JWT, not the row.
    await db
      .update(users)
      .set({ email: `stale-${task.id}@example.test` })
      .where(eq(users.authUserId, authUserId));
    await invalidate({ type: 'user', params: [authUserId] });

    const after = await caller.account.getMyAccount();
    expect(after?.email).toBe(setup.userEmail);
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
