import PostHogClient from '@op/analytics/client';
import { createHmac } from 'node:crypto';

export type SmsAnalyticsEvent =
  | 'sms_inbound_received'
  | 'sms_command_parsed'
  | 'sms_vote_recorded'
  | 'sms_signup_started'
  | 'sms_signup_completed'
  | 'sms_reply_sent'
  | 'sms_delivery_status'
  | 'sms_opt_out';

export type SmsAnalyticsProperties = Record<
  string,
  string | number | boolean | null
>;

// A raw phone number is personal data and must never reach PostHog. Without
// the secret the helper fails closed: no pseudonym, so no event.
export const smsAnalyticsDistinctId = (phone: string): string | null => {
  const secret = process.env.SMS_ANALYTICS_HMAC_SECRET;
  if (!secret || !phone) {
    return null;
  }
  return `sms:${createHmac('sha256', secret).update(phone).digest('hex')}`;
};

export const trackSmsEvent = async ({
  distinctId,
  event,
  properties,
}: {
  distinctId: string | null;
  event: SmsAnalyticsEvent;
  properties?: SmsAnalyticsProperties;
}): Promise<void> => {
  if (!distinctId) {
    return;
  }
  try {
    const posthog = PostHogClient();
    posthog.capture({ distinctId, event, properties });
    // SMS volume is low and the serverless instance can freeze right after
    // the response, so waiting on the batch interval would drop events.
    await posthog.flush();
  } catch {
    // Analytics never breaks the SMS flow.
  }
};

export const aliasSmsSignup = async ({
  authUserId,
  phoneDistinctId,
}: {
  authUserId: string;
  phoneDistinctId: string | null;
}): Promise<void> => {
  if (!phoneDistinctId) {
    return;
  }
  try {
    const posthog = PostHogClient();
    posthog.alias({ distinctId: authUserId, alias: phoneDistinctId });
    await posthog.flush();
  } catch {
    // Analytics never breaks the SMS flow.
  }
};
