import { describe, expect, it } from 'vitest';

import { getRetryAfterSeconds } from './retryAfter';

describe('getRetryAfterSeconds', () => {
  it('reads the wait from the per-user interval message', () => {
    expect(
      getRetryAfterSeconds(
        'For security purposes, you can only request this after 7 seconds.',
      ),
    ).toBe(7);
  });

  it('reads a one-second wait', () => {
    expect(
      getRetryAfterSeconds(
        'For security purposes, you can only request this after 1 second.',
      ),
    ).toBe(1);
  });

  it('gives no wait for the hourly cap', () => {
    expect(getRetryAfterSeconds('email rate limit exceeded')).toBeUndefined();
  });

  it('gives no wait for a zero-second message', () => {
    expect(
      getRetryAfterSeconds('you can only request this after 0 seconds.'),
    ).toBeUndefined();
  });
});
