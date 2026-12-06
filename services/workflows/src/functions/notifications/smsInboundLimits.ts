import { SMS_RATE_LIMIT_PER_NUMBER } from '@op/core/sms';

// The Inngest spelling of SMS_RATE_LIMIT_WINDOW_SECONDS.
const SMS_RATE_LIMIT_PERIOD = '1h';
export const SMS_THROTTLE_LIMIT = 200;
export const SMS_THROTTLE_PERIOD = '1h';

export const smsNumberRateLimit = (numberKey: string) =>
  ({
    key: numberKey,
    limit: SMS_RATE_LIMIT_PER_NUMBER,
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
  }) as const;
