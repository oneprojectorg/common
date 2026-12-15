import {
  SMS_PIPELINE_RATE_LIMIT_PER_NUMBER,
  SMS_RATE_LIMIT_PER_NUMBER,
} from '@op/core/sms';
import { describe, expect, it } from 'vitest';

import { smsNumberRateLimit, smsNumberThrottle } from './smsInboundLimits';

describe('smsNumberThrottle', () => {
  it('given a sender key, then the throttle is keyed by that sender', () => {
    expect(smsNumberThrottle('event.data.from').key).toBe('event.data.from');
  });

  it('given a sender key, then a short exchange of ten texts starts at once', () => {
    expect(smsNumberThrottle('event.data.from').burst).toBe(10);
  });

  it('given the per-sender rate limit, then the throttle sits above it over the same period', () => {
    const throttle = smsNumberThrottle('event.data.from');
    const rateLimit = smsNumberRateLimit('event.data.from');

    expect(throttle.period).toBe(rateLimit.period);
    expect(throttle.limit).toBeGreaterThan(rateLimit.limit);
  });

  it('given the burst, then it does not exceed the throttle limit', () => {
    const throttle = smsNumberThrottle('event.data.from');

    expect(throttle.burst).toBeLessThanOrEqual(throttle.limit);
  });
});

describe('smsNumberRateLimit', () => {
  it('given the webhook reply budget, then the pipeline rate limit sits above it', () => {
    const rateLimit = smsNumberRateLimit('event.data.from');

    expect(rateLimit.limit).toBe(SMS_PIPELINE_RATE_LIMIT_PER_NUMBER);
    expect(rateLimit.limit).toBeGreaterThan(SMS_RATE_LIMIT_PER_NUMBER);
  });
});
