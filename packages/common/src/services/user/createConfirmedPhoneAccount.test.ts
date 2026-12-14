import { TestPhoneAuthDataManager } from '@op/common/testing';
import { createSBServiceClient } from '@op/supabase/server';
import { describe, expect, it } from 'vitest';

import { parsePhoneNumber } from '../notification/schemas';
import { createConfirmedPhoneAccount } from './createConfirmedPhoneAccount';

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
});
