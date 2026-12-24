import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';

import en from '../lib/i18n/dictionaries/en.json';
import {
  getClaimEmailErrorMessage,
  getClaimPhoneErrorMessage,
  getOnboardingPath,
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
});

describe('getClaimEmailErrorMessage', () => {
  it('given the address already has an account, then the message is the one every other failed request gets', () => {
    const taken = getClaimEmailErrorMessage(
      { ok: false, code: 'email_exists' },
      t,
    );
    const other = getClaimEmailErrorMessage(
      { ok: false, code: 'over_email_send_rate_limit' },
      t,
    );

    expect(taken).toBe(other);
    expect(taken).toBe(t('onboarding.emailCodeNotSentError'));
    expect(taken).not.toMatch(/exists/i);
  });
});

describe('getOnboardingPath', () => {
  it('given a localized destination, then onboarding asks for personal details and returns there', () => {
    expect(getOnboardingPath('/es/decisions/pb/current')).toBe(
      '/es/start?promote=1&redirect=%2Fes%2Fdecisions%2Fpb%2Fcurrent',
    );
  });

  it('given personal details are not wanted, then the path says so', () => {
    expect(
      getOnboardingPath('/en/decisions/pb/current', { personalDetails: false }),
    ).toBe(
      '/en/start?promote=1&details=0&redirect=%2Fen%2Fdecisions%2Fpb%2Fcurrent',
    );
  });

  it('given an unsafe destination, then onboarding returns to the default locale root', () => {
    expect(getOnboardingPath('https://evil.example')).toBe(
      '/en/start?promote=1&redirect=%2F',
    );
  });
});
