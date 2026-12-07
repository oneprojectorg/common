import { SMS_PIPELINE_RATE_LIMIT_PER_NUMBER } from '@op/core/sms';

// The Inngest spelling of SMS_RATE_LIMIT_WINDOW_SECONDS.
const SMS_RATE_LIMIT_PERIOD = '1h';
// Derived, not a literal, so the throttle keeps sitting above the rate
// limit when the rate limit is tuned: were they equal, the throttle's
// even spacing would bind first and quietly become the real limit.
const SMS_THROTTLE_LIMIT = SMS_PIPELINE_RATE_LIMIT_PER_NUMBER * 2;
const SMS_THROTTLE_PERIOD = '1h';
// Inngest's throttle is GCRA: run starts are spaced evenly through the
// period unless a burst allowance lets a short exchange start at once.
// Ten covers a member texting picks and SUBMIT back to back; past it,
// spacing applies.
const SMS_THROTTLE_BURST = 10;

export const smsNumberRateLimit = (numberKey: string) =>
  ({
    key: numberKey,
    limit: SMS_PIPELINE_RATE_LIMIT_PER_NUMBER,
    period: SMS_RATE_LIMIT_PERIOD,
  }) as const;

// Keyed per sender: unkeyed, the throttle is one bucket for the whole
// deployment, and 200 texts an hour across every member stalls everyone's
// replies behind the webhook's "working on it" ack. Per sender it is a
// burst backstop that sits above the per-sender rate limit.
export const smsNumberThrottle = (numberKey: string) =>
  ({
    key: numberKey,
    limit: SMS_THROTTLE_LIMIT,
    period: SMS_THROTTLE_PERIOD,
    burst: SMS_THROTTLE_BURST,
  }) as const;
