import { RateLimitError } from '@op/common';
import {
  inviteEmail,
  signUpAllowlistedUser,
  signUpNonAllowlistedUser,
} from '@op/common/testing';
import { randomUUID } from 'crypto';
import { describe, expect, it } from 'vitest';

import { appRouter } from '..';
import {
  accessTierGatingCell,
  describeAccessTierGating,
} from '../../test/helpers/gating';
import type {
  GatingCaller,
  GatingTestCtx,
} from '../../test/helpers/gating/callers';
import { createTestContextWithSession } from '../../test/supabase-utils';
import { createCallerFactory } from '../../trpcFactory';
import { getCodeSendError } from './login';

const createCaller = createCallerFactory(appRouter);

// account.login is a PUBLIC `commonProcedure` — it has no authentication
// middleware and ignores the caller's JWT entirely (it gates on the *input*
// email against the invite allow-list, not on the session). This matrix
// documents that all three caller kinds reach the handler identically.
//
// `usingOAuth: true` skips the OTP send side-effect, and each cell logs in with
// a freshly invited email, so the handler returns `true` regardless of who is
// calling.
const loginInvited = async (
  caller: GatingCaller,
  onTestFinished: GatingTestCtx['onTestFinished'],
) => {
  const email = `gate-${randomUUID()}@example.com`;
  await inviteEmail(email, onTestFinished);
  return caller.account.login({ email, usingOAuth: true });
};

describeAccessTierGating('account.login', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller',
    async ({ callers, onTestFinished }) => {
      const caller = await callers.noJwt();
      await expect(loginInvited(caller, onTestFinished)).resolves.toBe(true);
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers, onTestFinished }) => {
      const caller = await callers.anonJwt();
      await expect(loginInvited(caller, onTestFinished)).resolves.toBe(true);
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller',
    async ({ callers, onTestFinished }) => {
      const caller = await callers.userJwt();
      await expect(loginInvited(caller, onTestFinished)).resolves.toBe(true);
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller',
    async ({ callers, onTestFinished }) => {
      const caller = await callers.networkJwt();
      await expect(loginInvited(caller, onTestFinished)).resolves.toBe(true);
    },
  ),
});

// The invite gate decides admission along two independent axes: whether the
// email already owns an account (`auth.users`) and whether it is invited (an
// allow-list entry). The email domain is not an axis: a network-domain email
// with no allow-list entry is not invited. Only the no-account + not-invited
// cell is waitlisted: an existing account may always log back in, and an
// invited newcomer may sign up.
//
//                     | allow-listed | not invited |
//   no account        |    admit     |  waitlist   |
//   existing account  |    admit     |    admit    |
//
// Every cell calls with `usingOAuth: true` and no session, so it asserts the
// gate decision alone — no OTP send or account-creation side effects, and the
// created-by-this-sign-in OAuth caveat (exercised in loginOAuthCleanup.test.ts)
// stays out of play.
describe.concurrent('account.login: allow-list × account-existence matrix', () => {
  const createAnonymousCaller = async () =>
    createCaller(await createTestContextWithSession(null));

  it('admits an allow-listed email with no account (first-time signup)', async ({
    onTestFinished,
  }) => {
    const email = `invited-new-${randomUUID()}@example.com`;
    await inviteEmail(email, onTestFinished);

    const caller = await createAnonymousCaller();
    await expect(
      caller.account.login({ email, usingOAuth: true }),
    ).resolves.toBe(true);
  });

  it('waitlists a network-domain email with no account and no invite', async () => {
    const email = `member-new-${randomUUID()}@oneproject.org`;

    const caller = await createAnonymousCaller();
    await expect(
      caller.account.login({ email, usingOAuth: true }),
    ).rejects.toThrow(/invite-only/);
  });

  it('waitlists an uninvited email with no account', async () => {
    const email = `stranger-${randomUUID()}@example.com`;

    const caller = await createAnonymousCaller();
    await expect(
      caller.account.login({ email, usingOAuth: true }),
    ).rejects.toThrow(/invite-only/);
  });

  it('admits an allow-listed email with an existing account', async ({
    onTestFinished,
  }) => {
    const { email } = await signUpAllowlistedUser(onTestFinished);

    const caller = await createAnonymousCaller();
    await expect(
      caller.account.login({ email, usingOAuth: true }),
    ).resolves.toBe(true);
  });

  it('admits an uninvited email with an existing account (claim-flow accounts)', async ({
    onTestFinished,
  }) => {
    const { email } = await signUpNonAllowlistedUser(onTestFinished);

    const caller = await createAnonymousCaller();
    await expect(
      caller.account.login({ email, usingOAuth: true }),
    ).resolves.toBe(true);
  });
});

describe('getCodeSendError', () => {
  it('turns the per-user interval refusal into a 429 with the wait', () => {
    const error = getCodeSendError({
      code: 'over_email_send_rate_limit',
      message:
        'For security purposes, you can only request this after 7 seconds.',
    });

    expect(error).toBeInstanceOf(RateLimitError);
    expect(error.statusCode).toBe(429);
    expect(error).toHaveProperty('retryAfterSeconds', 7);
  });

  it('turns the hourly cap into a 429 with no wait', () => {
    const error = getCodeSendError({
      code: 'over_email_send_rate_limit',
      message: 'email rate limit exceeded',
    });

    expect(error).toBeInstanceOf(RateLimitError);
    expect(error).toHaveProperty('retryAfterSeconds', undefined);
  });

  it('turns any other 429 into a rate limit', () => {
    const error = getCodeSendError({
      status: 429,
      message: 'Request rate limit reached',
    });

    expect(error).toBeInstanceOf(RateLimitError);
    expect(error).toHaveProperty('retryAfterSeconds', undefined);
  });

  it('keeps any other refusal a generic sign-in error', () => {
    const error = getCodeSendError({
      code: 'unexpected_failure',
      message: 'Error sending magic link email',
    });

    expect(error).not.toBeInstanceOf(RateLimitError);
    expect(error.statusCode).toBe(500);
    expect(error.message).toMatch(/error signing you in/);
  });
});
