import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';

import en from '../lib/i18n/dictionaries/en.json';
import {
  getClaimEmailErrorMessage,
  getClaimPhoneErrorMessage,
} from './useClaimAccount';

const t = createTranslator({ locale: 'en', messages: en });

describe('getClaimPhoneErrorMessage', () => {
  it('given the number already has an account, then the message is the one every other failed request gets', () => {
    const taken = getClaimPhoneErrorMessage(
      { ok: false, code: 'phone_exists' },
      t,
    );
    const other = getClaimPhoneErrorMessage(
      { ok: false, code: 'sms_send_failed' },
      t,
    );

    expect(taken).toBe(other);
    expect(taken).toBe(t('onboarding.phoneCodeNotSentError'));
    expect(taken).not.toMatch(/exists/i);
  });

  it('given the session already belongs to a full account, then the message says to reload', () => {
    expect(
      getClaimPhoneErrorMessage({ ok: false, alreadySignedIn: true }, t),
    ).toBe(t('onboarding.alreadySignedInError'));
  });

  it('given the send was refused for timing, then the message asks to wait', () => {
    expect(
      getClaimPhoneErrorMessage(
        {
          ok: false,
          code: 'over_sms_send_rate_limit',
          message:
            'For security purposes, you can only request this after 42 seconds.',
        },
        t,
      ),
    ).toBe(t('auth.resendTooSoonError'));
  });

  it('given a 429 with an unfamiliar code, then the message says to try later', () => {
    expect(
      getClaimPhoneErrorMessage(
        {
          ok: false,
          code: 'over_request_rate_limit',
          status: 429,
          message: 'Request rate limit reached',
        },
        t,
      ),
    ).toBe(t('auth.codeSendLimitError'));
  });
});

describe('getClaimEmailErrorMessage', () => {
  it('given the address already has an account, then the message is the one every other failed request gets', () => {
    const taken = getClaimEmailErrorMessage(
      { ok: false, code: 'email_exists' },
      t,
    );
    const other = getClaimEmailErrorMessage(
      { ok: false, code: 'unexpected_failure' },
      t,
    );

    expect(taken).toBe(other);
    expect(taken).toBe(t('onboarding.emailCodeNotSentError'));
    expect(taken).not.toMatch(/exists/i);
  });

  it('given the send was refused for timing, then the message asks to wait', () => {
    expect(
      getClaimEmailErrorMessage(
        {
          ok: false,
          code: 'over_email_send_rate_limit',
          message:
            'For security purposes, you can only request this after 9 seconds.',
        },
        t,
      ),
    ).toBe(t('auth.resendTooSoonError'));
  });

  it('given the hourly cap was hit, then the message says to try later', () => {
    expect(
      getClaimEmailErrorMessage(
        {
          ok: false,
          code: 'over_email_send_rate_limit',
          message: 'email rate limit exceeded',
        },
        t,
      ),
    ).toBe(t('auth.codeSendLimitError'));
  });
});
