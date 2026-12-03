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
