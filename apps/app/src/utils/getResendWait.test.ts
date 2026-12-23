import { describe, expect, it } from 'vitest';

import { getResendWait } from './getResendWait';

const intervalMessage =
  'For security purposes, you can only request this after 7 seconds.';

describe('getResendWait', () => {
  describe('tRPC errors from account.login', () => {
    it('reads the wait from a 429', () => {
      expect(
        getResendWait({
          message: intervalMessage,
          data: { httpStatus: 429, retryAfterSeconds: 7 },
        }),
      ).toEqual({ retryAfterSeconds: 7 });
    });

    it('gives a 429 with no wait as a refusal without a wait', () => {
      expect(
        getResendWait({
          message: 'email rate limit exceeded',
          data: { httpStatus: 429 },
        }),
      ).toEqual({ retryAfterSeconds: undefined });
    });

    it('ignores any other status', () => {
      expect(
        getResendWait({
          message: 'invite-only',
          data: { httpStatus: 401 },
        }),
      ).toBeNull();
    });
  });

  describe('Supabase Auth errors', () => {
    it('reads the wait from the per-user interval refusal', () => {
      expect(
        getResendWait({
          status: 429,
          code: 'over_email_send_rate_limit',
          message: intervalMessage,
        }),
      ).toEqual({ retryAfterSeconds: 7 });
    });

    it('gives the hourly cap as a refusal without a wait', () => {
      expect(
        getResendWait({
          status: 429,
          code: 'over_email_send_rate_limit',
          message: 'email rate limit exceeded',
        }),
      ).toEqual({ retryAfterSeconds: undefined });
    });

    it('recognises the SMS refusal by its code', () => {
      expect(
        getResendWait({
          code: 'over_sms_send_rate_limit',
          message:
            'For security purposes, you can only request this after 4 seconds.',
        }),
      ).toEqual({ retryAfterSeconds: 4 });
    });

    it('ignores Twilio max-attempts, which has no wait to count down', () => {
      expect(
        getResendWait({
          status: 422,
          code: 'sms_send_failed',
          message:
            'Error sending confirmation OTP to provider: Max send attempts reached (60203)',
        }),
      ).toBeNull();
    });
  });

  it('ignores anything that is not an error object', () => {
    expect(getResendWait(null)).toBeNull();
    expect(getResendWait('rate limited')).toBeNull();
  });
});
