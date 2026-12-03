import { smsAnalyticsDistinctId, trackSmsEvent } from '@op/analytics/sms';
import {
  type PhoneNumber,
  RateLimitError,
  getSmsProvider,
  safeParsePhoneNumber,
} from '@op/common';
import type { inngest } from '@op/events';
import { logger } from '@op/logging';
import type { GetStepTools } from 'inngest';

export const INVALID_PHONE_RESULT = {
  message: 'invalid phone number',
} as const;

export const SMS_UNAVAILABLE_RESULT = {
  message: 'sms sending unavailable',
} as const;

export const parseInboundNumber = (
  from: string,
  skipped: string,
): PhoneNumber | null => {
  const parsed = safeParsePhoneNumber(from);
  if (parsed.success) {
    return parsed.data;
  }
  logger.info(`Inbound SMS from a non-E.164 number, skipping ${skipped}`, {
    reason: parsed.error.message,
  });
  return null;
};

export const createTextSender = ({
  step,
  to,
  from,
  purpose,
  context,
  distinctId,
}: {
  step: GetStepTools<typeof inngest>;
  to: PhoneNumber;
  from?: PhoneNumber;
  purpose: string;
  context?: Record<string, unknown>;
  // The recipient's auth user id when the caller knows the account. Without
  // it the capture falls back to the phone pseudonym, which splits a known
  // member into two PostHog persons.
  distinctId?: string | null;
}) => {
  const provider = getSmsProvider();
  if (!provider?.sendSms) {
    logger.error(
      `Cannot ${purpose}: no Twilio Messaging Service configured`,
      context,
    );
    return null;
  }
  const sendSms = provider.sendSms;
  return (stepId: string, label: string, body: string) =>
    step.run(stepId, async () => {
      const result = await sendSms({ to, body, ...(from ? { from } : {}) });
      await trackSmsEvent({
        distinctId: distinctId ?? smsAnalyticsDistinctId(to),
        event: 'sms_reply_sent',
        properties: {
          purpose,
          status: result.status,
          retryable: result.status === 'rejected' ? result.retryable : null,
          reason: result.status === 'rejected' ? result.reason : null,
          provider_message_id:
            result.status === 'accepted' ? result.providerMessageId : null,
        },
      });
      if (result.status === 'rejected' && result.retryable) {
        throw new RateLimitError(`${label} send rejected: ${result.reason}`);
      }
      return result;
    });
};
