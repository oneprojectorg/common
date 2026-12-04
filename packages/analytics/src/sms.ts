import PostHogClient from '@op/analytics/client';
import { createHash, createHmac } from 'node:crypto';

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

// A slow PostHog must not hold the Twilio webhook response past this.
// The flush keeps sending in the background after the race settles.
const FLUSH_DEADLINE_MS = 1_000;

const flushWithDeadline = async (posthog: {
  flush: () => Promise<unknown>;
}): Promise<void> => {
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      posthog.flush().catch(() => undefined),
      new Promise<void>((resolve) => {
        deadline = setTimeout(resolve, FLUSH_DEADLINE_MS);
      }),
    ]);
  } finally {
    clearTimeout(deadline);
  }
};

// PostHog drops a later event that repeats an earlier event's uuid, so a
// webhook retry cannot inflate counts. The digest only has to be stable.
const dedupeUuid = (key: string): string => {
  const hex = createHash('sha256').update(key).digest('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-');
};

/**
 * Queues one SMS event without flushing, so a caller on a hot path can
 * capture several events and pay for one flush. Pair every capture with a
 * later `flushSmsAnalytics`; on a serverless instance the batch interval
 * alone can be frozen away with the instance.
 */
export const captureSmsEvent = ({
  distinctId,
  event,
  properties,
  dedupeKey,
}: {
  distinctId: string | null;
  event: SmsAnalyticsEvent;
  properties?: SmsAnalyticsProperties;
  dedupeKey?: string;
}): void => {
  if (!distinctId) {
    return;
  }
  try {
    PostHogClient().capture({
      distinctId,
      event,
      properties,
      ...(dedupeKey ? { uuid: dedupeUuid(dedupeKey) } : {}),
    });
  } catch {
    // Analytics never breaks the SMS flow.
  }
};

/**
 * Queues the signup alias without flushing. The counterpart of
 * `captureSmsEvent` for `aliasSmsSignup`.
 */
export const captureSmsSignupAlias = ({
  authUserId,
  phoneDistinctId,
}: {
  authUserId: string;
  phoneDistinctId: string | null;
}): void => {
  if (!phoneDistinctId) {
    return;
  }
  try {
    PostHogClient().alias({ distinctId: authUserId, alias: phoneDistinctId });
  } catch {
    // Analytics never breaks the SMS flow.
  }
};

/**
 * Sends everything queued, waiting at most the flush deadline. One call
 * covers every `captureSmsEvent` and `captureSmsSignupAlias` before it.
 */
export const flushSmsAnalytics = async (): Promise<void> => {
  try {
    await flushWithDeadline(PostHogClient());
  } catch {
    // Analytics never breaks the SMS flow.
  }
};

export const trackSmsEvent = async ({
  distinctId,
  event,
  properties,
  dedupeKey,
}: {
  distinctId: string | null;
  event: SmsAnalyticsEvent;
  properties?: SmsAnalyticsProperties;
  dedupeKey?: string;
}): Promise<void> => {
  if (!distinctId) {
    return;
  }
  // SMS volume is low and the serverless instance can freeze right after
  // the response, so waiting on the batch interval would drop events.
  captureSmsEvent({ distinctId, event, properties, dedupeKey });
  await flushSmsAnalytics();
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
  captureSmsSignupAlias({ authUserId, phoneDistinctId });
  await flushSmsAnalytics();
};
