import { getRetryAfterSeconds } from '@op/common/client';

import type { TranslateFn } from '@/lib/i18n/routing';

export interface ResendWait {
  retryAfterSeconds?: number;
}

const RATE_LIMIT_CODES = new Set([
  'over_email_send_rate_limit',
  'over_sms_send_rate_limit',
]);

export const getResendWait = (error: unknown): ResendWait | null => {
  if (!isObject(error)) {
    return null;
  }

  if ('data' in error && isObject(error.data)) {
    const { data } = error;

    if (!('httpStatus' in data) || data.httpStatus !== 429) {
      return null;
    }

    return {
      retryAfterSeconds:
        'retryAfterSeconds' in data && isPositiveNumber(data.retryAfterSeconds)
          ? data.retryAfterSeconds
          : undefined,
    };
  }

  const isRateLimited =
    ('status' in error && error.status === 429) ||
    ('code' in error &&
      typeof error.code === 'string' &&
      RATE_LIMIT_CODES.has(error.code));

  if (!isRateLimited) {
    return null;
  }

  return {
    retryAfterSeconds:
      'message' in error && typeof error.message === 'string'
        ? getRetryAfterSeconds(error.message)
        : undefined,
  };
};

/** Copy for a send refused for timing, or `undefined` for any other failure. */
export function getRefusedSendMessage(
  failure: unknown,
  t: TranslateFn,
): string | undefined {
  const refusal = getResendWait(failure);
  if (!refusal) {
    return undefined;
  }
  return refusal.retryAfterSeconds
    ? t('auth.resendTooSoonError')
    : t('auth.codeSendLimitError');
}

const isObject = (value: unknown): value is object =>
  typeof value === 'object' && value !== null;

const isPositiveNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;
