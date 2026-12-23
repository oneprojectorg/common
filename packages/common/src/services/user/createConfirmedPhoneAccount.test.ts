import { TestPhoneAuthDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { authUsers } from '@op/db/schema';
import { createSBServiceClient } from '@op/supabase/server';
import {
  AuthApiError,
  type AuthError,
  AuthRetryableFetchError,
  GoTrueAdminApi,
} from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

import { CommonError } from '../../utils/error';
import {
  type PhoneNumber,
  parsePhoneNumber,
  toGoTruePhoneFormat,
} from '../notification/schemas';
import { createConfirmedPhoneAccount } from './createConfirmedPhoneAccount';

// A prototype spy, not vi.mock: the integration project shares its module
// cache across files, so a per-file vi.mock misses a module another file loaded.
const failCreateUser = (
  error: AuthError,
  onTestFinished: (fn: () => void) => void,
) => {
  const createUser = vi
    .spyOn(GoTrueAdminApi.prototype, 'createUser')
    .mockResolvedValue({ data: { user: null }, error });
  onTestFinished(() => createUser.mockRestore());
};

const readAppMetadata = async (phone: PhoneNumber) => {
  const [row] = await db
    .select({ rawAppMetaData: authUsers.rawAppMetaData })
    .from(authUsers)
    .where(eq(authUsers.phone, toGoTruePhoneFormat(phone)))
    .limit(1);
  return row?.rawAppMetaData;
};

describe('createConfirmedPhoneAccount against GoTrue', () => {
  it('given the account was created for a text, when the same text asks again, then the same account comes back as created', async ({
    task,
    onTestFinished,
  }) => {
    const phone = parsePhoneNumber('+15005550033');
    new TestPhoneAuthDataManager(
      task.id,
      onTestFinished,
    ).cleanupByPhoneOnFinish(phone);

    const first = await createConfirmedPhoneAccount({
      phone,
      signupMessageSid: 'SM-first',
    });
    const retried = await createConfirmedPhoneAccount({
      phone,
      signupMessageSid: 'SM-first',
    });

    expect(first.status).toBe('created');
    expect(retried).toEqual(first);
    expect(await readAppMetadata(phone)).toEqual(
      expect.objectContaining({
        provider: 'phone',
        sms_signup_message_sid: 'SM-first',
      }),
    );
  });

  it('given the account was created for one text, when another text asks, then it reports the account as already confirmed', async ({
    task,
    onTestFinished,
  }) => {
    const phone = parsePhoneNumber('+15005550034');
    new TestPhoneAuthDataManager(
      task.id,
      onTestFinished,
    ).cleanupByPhoneOnFinish(phone);

    const first = await createConfirmedPhoneAccount({
      phone,
      signupMessageSid: 'SM-first',
    });
    const second = await createConfirmedPhoneAccount({
      phone,
      signupMessageSid: 'SM-second',
    });

    expect(first.status).toBe('created');
    expect(second).toEqual({
      status: 'already_confirmed',
      authUserId: first.status === 'created' ? first.authUserId : null,
    });
  });

  it('given a number confirmed outside SMS signup, when a text asks, then it reports the account as already confirmed', async ({
    task,
    onTestFinished,
  }) => {
    const phone = parsePhoneNumber('+15005550037');
    new TestPhoneAuthDataManager(
      task.id,
      onTestFinished,
    ).cleanupByPhoneOnFinish(phone);
    const { data } = await createSBServiceClient().auth.admin.createUser({
      phone,
      phone_confirm: true,
    });

    const result = await createConfirmedPhoneAccount({
      phone,
      signupMessageSid: 'SM-first',
    });

    expect(result).toEqual({
      status: 'already_confirmed',
      authUserId: data.user?.id,
    });
  });

  it('given an unconfirmed account for the number, when a text asks, then the account is confirmed and stamped and keeps its provider', async ({
    task,
    onTestFinished,
  }) => {
    const phone = parsePhoneNumber('+15005550039');
    new TestPhoneAuthDataManager(
      task.id,
      onTestFinished,
    ).cleanupByPhoneOnFinish(phone);
    const { data } = await createSBServiceClient().auth.admin.createUser({
      phone,
    });

    const result = await createConfirmedPhoneAccount({
      phone,
      signupMessageSid: 'SM-first',
    });

    expect(result).toEqual({ status: 'created', authUserId: data.user?.id });
    expect(await readAppMetadata(phone)).toEqual(
      expect.objectContaining({
        provider: 'phone',
        sms_signup_message_sid: 'SM-first',
      }),
    );
  });

  it('given GoTrue fails without answering, when a text asks, then it throws so the step retries', async ({
    onTestFinished,
  }) => {
    failCreateUser(
      new AuthRetryableFetchError('fetch failed', 0),
      onTestFinished,
    );

    await expect(
      createConfirmedPhoneAccount({
        phone: parsePhoneNumber('+15005550033'),
        signupMessageSid: 'SM-first',
      }),
    ).rejects.toBeInstanceOf(CommonError);
  });

  it('given GoTrue refuses the account, when a text asks, then it reports the refusal', async ({
    onTestFinished,
  }) => {
    failCreateUser(
      new AuthApiError('Phone number is invalid', 422, 'validation_failed'),
      onTestFinished,
    );

    await expect(
      createConfirmedPhoneAccount({
        phone: parsePhoneNumber('+15005550033'),
        signupMessageSid: 'SM-first',
      }),
    ).resolves.toEqual({ status: 'rejected', reason: 'unknown' });
  });
});
