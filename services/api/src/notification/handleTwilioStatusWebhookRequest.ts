import { smsAnalyticsDistinctId, trackSmsEvent } from '@op/analytics/sms';
import {
  parseTwilioStatusCallback,
  verifyTwilioWebhookSignature,
} from '@op/common';
import { logger } from '@op/logging';

export interface TwilioStatusWebhookRequest {
  rawBody: string;
  signature: string | undefined;
  url: string;
}

export const handleTwilioStatusWebhookRequest = async ({
  rawBody,
  signature,
  url,
}: TwilioStatusWebhookRequest): Promise<{ status: number; body?: string }> => {
  const authToken = process.env.TWILIO_AUTH_TOKEN;

  if (!authToken) {
    logger.error(
      'Twilio status webhook received but TWILIO_AUTH_TOKEN is unset',
    );
    return { status: 503 };
  }

  if (!signature) {
    logger.warn('Twilio status webhook missing X-Twilio-Signature');
    return { status: 401 };
  }

  const params = Object.fromEntries(new URLSearchParams(rawBody));

  if (!verifyTwilioWebhookSignature({ authToken, signature, url, params })) {
    logger.warn('Twilio status webhook signature verification failed');
    return { status: 401 };
  }

  const callback = parseTwilioStatusCallback(params);

  logger.info('Twilio message status callback', {
    messageSid: callback.messageSid,
    status: callback.status,
    errorCode: callback.errorCode,
  });

  await trackSmsEvent({
    distinctId: smsAnalyticsDistinctId(callback.to),
    event: 'sms_delivery_status',
    properties: {
      status: callback.status,
      provider_message_id: callback.messageSid,
      error_code: callback.errorCode ?? null,
    },
    // The status keeps one message's separate updates separate; only a
    // retried callback for the same transition collapses.
    dedupeKey: `${callback.messageSid}:${callback.status}:sms_delivery_status`,
  });

  return { status: 200, body: '<Response></Response>' };
};
