import { getRetryAfterSeconds } from '@op/common/client';

export interface ResendWait {
  retryAfterSeconds?: number;
}

const RATE_LIMIT_CODES = new Set([
  'over_email_send_rate_limit',
  'over_sms_send_rate_limit',
]);

/**
 * Reads a refused code send from either an `account.login` tRPC error or a
 * Supabase Auth error. Returns `null` for any other failure.
 */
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

const isObject = (value: unknown): value is object =>
  typeof value === 'object' && value !== null;

const isPositiveNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;
