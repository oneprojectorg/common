import { SMS_PIPELINE_RATE_LIMIT_PER_NUMBER } from '@op/core/sms';

// The Inngest spelling of SMS_RATE_LIMIT_WINDOW_SECONDS.
const SMS_RATE_LIMIT_PERIOD = '1h';
const SMS_THROTTLE_HEADROOM_FACTOR = 2;
const SMS_THROTTLE_LIMIT =
  SMS_PIPELINE_RATE_LIMIT_PER_NUMBER * SMS_THROTTLE_HEADROOM_FACTOR;
const SMS_THROTTLE_PERIOD = '1h';
const SMS_THROTTLE_BURST = 10;

export const smsNumberRateLimit = (numberKey: string) =>
  ({
    key: numberKey,
    limit: SMS_PIPELINE_RATE_LIMIT_PER_NUMBER,
    period: SMS_RATE_LIMIT_PERIOD,
  }) as const;

export const smsNumberThrottle = (numberKey: string) =>
  ({
    key: numberKey,
    limit: SMS_THROTTLE_LIMIT,
    period: SMS_THROTTLE_PERIOD,
    burst: SMS_THROTTLE_BURST,
  }) as const;
