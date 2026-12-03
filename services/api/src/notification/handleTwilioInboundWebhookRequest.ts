import {
  aliasSmsSignup,
  smsAnalyticsDistinctId,
  trackSmsEvent,
} from '@op/analytics/sms';
import {
  SMS_COMMAND_ACK_MESSAGE,
  extractSmsCode,
  findDecisionPhoneNumber,
  getPhoneSignupState,
  isCarrierKeyword,
  isServerFeatureEnabled,
  parseCarrierKeyword,
  parseProposalCodes,
  parseSmsCommand,
  parseTwilioInboundMessage,
  safeParsePhoneNumber,
  verifyTwilioWebhookSignature,
} from '@op/common';
import { SMS_COMMANDS_FEATURE_FLAG, type SmsKeyword } from '@op/core/sms';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

const EMPTY_TWIML = '<Response></Response>';
// Every command reply, the quick help's included, crosses several Inngest
// invocations and arrives seconds later; the help exemption is deliberate.
const ACK_EXEMPT_KEYWORDS: ReadonlySet<SmsKeyword> = new Set(['info-help']);
const COMMAND_ACK_TWIML = `<Response><Message>${SMS_COMMAND_ACK_MESSAGE}</Message></Response>`;

export interface TwilioInboundWebhookRequest {
  rawBody: string;
  signature: string | undefined;
  url: string;
}

export const handleTwilioInboundWebhookRequest = async ({
  rawBody,
  signature,
  url,
}: TwilioInboundWebhookRequest): Promise<{ status: number; body?: string }> => {
  const params = Object.fromEntries(new URLSearchParams(rawBody));

  logger.info('Twilio inbound webhook received', {
    ...describeUrl(url),
    hasSignature: Boolean(signature),
    bodyLength: rawBody.length,
    paramKeys: Object.keys(params),
  });

  const authToken = process.env.TWILIO_AUTH_TOKEN;

  if (!authToken) {
    logger.error(
      'Twilio inbound webhook received but TWILIO_AUTH_TOKEN is unset',
    );
    return { status: 503 };
  }

  if (!signature) {
    logger.warn('Twilio inbound webhook missing X-Twilio-Signature');
    return { status: 401 };
  }

  if (!verifyTwilioWebhookSignature({ authToken, signature, url, params })) {
    logger.warn('Twilio inbound webhook signature verification failed');
    return { status: 401 };
  }

  const message = parseTwilioInboundMessage(params);

  if (!message.messageSid) {
    logger.warn('Twilio inbound webhook missing MessageSid');
    return { status: 400 };
  }

  const carrierKeyword = isCarrierKeyword(message.optOutType)
    ? message.optOutType
    : parseCarrierKeyword(message.body);

  const decision = await resolveDecisionSlug(message.to);

  if (carrierKeyword) {
    logger.info('Twilio inbound message is a carrier keyword, left to Twilio', {
      messageSid: message.messageSid,
      carrierKeyword,
    });
    // The account is not resolved on this branch, so the sender stays a
    // pseudonym and known_sender stays null.
    const distinctId = smsAnalyticsDistinctId(message.from);
    await trackSmsEvent({
      distinctId,
      event: 'sms_inbound_received',
      properties: {
        decision,
        known_sender: null,
        carrier_keyword: carrierKeyword,
      },
      dedupeKey: `${message.messageSid}:sms_inbound_received`,
    });
    if (carrierKeyword === 'STOP') {
      await trackSmsEvent({
        distinctId,
        event: 'sms_opt_out',
        properties: { decision },
        dedupeKey: `${message.messageSid}:sms_opt_out`,
      });
    }
    return { status: 200, body: EMPTY_TWIML };
  }

  const { keyword, argument } = parseSmsCommand(message.body);
  const authUserId = await resolveInboundAccount(message.from);

  const phoneDistinctId = smsAnalyticsDistinctId(message.from);
  if (typeof authUserId === 'string') {
    // An existing confirmed account never runs SMS signup, so the merge that
    // signup performs happens here: replies, receipts and opt-outs captured
    // under the phone pseudonym join the account's person.
    await aliasSmsSignup({ authUserId, phoneDistinctId });
  }
  await trackSmsEvent({
    distinctId: typeof authUserId === 'string' ? authUserId : phoneDistinctId,
    event: 'sms_inbound_received',
    properties: {
      decision,
      known_sender: authUserId === undefined ? null : authUserId !== null,
      carrier_keyword: null,
    },
    dedupeKey: `${message.messageSid}:sms_inbound_received`,
  });

  await inngest.send({
    id: `sms-inbound-${message.messageSid}`,
    name: Events.smsInboundReceived.name,
    data: {
      from: message.from,
      messageSid: message.messageSid,
      code: extractSmsCode(message.body),
      keyword,
      argument,
      to: message.to || null,
      body: message.body,
      ...(authUserId !== undefined ? { authUserId } : {}),
    },
  });

  logger.info('Twilio inbound message received', {
    messageSid: message.messageSid,
  });

  const slowCommand =
    keyword !== null
      ? !ACK_EXEMPT_KEYWORDS.has(keyword)
      : parseProposalCodes(message.body) !== null;
  // When the kill switch is off or unreadable, the pipeline sends nothing, so
  // no ack goes out. The cached read can lag a switch-off by its 60s TTL.
  const acknowledge =
    typeof authUserId === 'string' &&
    slowCommand &&
    (await isServerFeatureEnabled({
      key: SMS_COMMANDS_FEATURE_FLAG,
      distinctId: 'server',
    }));

  return {
    status: 200,
    body: acknowledge ? COMMAND_ACK_TWIML : EMPTY_TWIML,
  };
};

const resolveDecisionSlug = async (to: string): Promise<string | null> => {
  if (!to) {
    return null;
  }
  try {
    const found = await findDecisionPhoneNumber({ phone: to });
    return found?.slug ?? null;
  } catch (error) {
    logger.error('Could not resolve the decision line for an inbound SMS', {
      error,
    });
    return null;
  }
};

const resolveInboundAccount = async (
  from: string,
): Promise<string | null | undefined> => {
  const parsed = safeParsePhoneNumber(from);
  if (!parsed.success) {
    return null;
  }
  try {
    const state = await getPhoneSignupState({ phone: parsed.data });
    return state.status === 'confirmed' ? state.authUserId : null;
  } catch (error) {
    // The functions fall back to their own lookup when the field is absent.
    logger.error('Could not resolve the inbound SMS account', { error });
    return undefined;
  }
};

const describeUrl = (url: string) => {
  try {
    const { host, pathname, search } = new URL(url);
    return { host, pathname, hasQuery: search.length > 0 };
  } catch {
    return { host: null, pathname: null, hasQuery: false };
  }
};
