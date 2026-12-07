import {
  captureSmsEvent,
  captureSmsSignupAlias,
  flushSmsAnalytics,
  smsAnalyticsDistinctId,
} from '@op/analytics/sms';
import { incrementWithStatus } from '@op/cache';
import {
  SMS_COMMAND_ACK_MESSAGE,
  composeSmsCommandListReply,
  composeSmsCommandReply,
  extractSmsCode,
  findDecisionPhoneNumber,
  getPhoneSignupState,
  isCarrierKeyword,
  isServerFeatureEnabled,
  parseCarrierKeyword,
  parseProposalCodes,
  parseSmsCommand,
  parseTwilioInboundMessage,
  prepareSmsCommand,
  safeParsePhoneNumber,
  verifyTwilioWebhookSignature,
} from '@op/common';
import {
  SMS_COMMANDS_FEATURE_FLAG,
  SMS_RATE_LIMIT_PER_NUMBER,
  SMS_RATE_LIMIT_WINDOW_SECONDS,
  type SmsKeyword,
} from '@op/core/sms';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';
import { waitUntil } from '@vercel/functions';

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

  if (carrierKeyword) {
    logger.info('Twilio inbound message is a carrier keyword, left to Twilio', {
      messageSid: message.messageSid,
      carrierKeyword,
    });
    const decision = (await resolveDecisionLine(message.to))?.slug ?? null;
    // The account is not resolved on this branch, so the sender stays a
    // pseudonym and known_sender stays null.
    const distinctId = smsAnalyticsDistinctId(message.from);
    captureSmsEvent({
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
      captureSmsEvent({
        distinctId,
        event: 'sms_opt_out',
        properties: { decision },
        dedupeKey: `${message.messageSid}:sms_opt_out`,
      });
    }
    scheduleSmsAnalyticsFlush();
    return { status: 200, body: EMPTY_TWIML };
  }

  const { keyword, argument } = parseSmsCommand(message.body);
  // Two independent reads; together they are the slower one, not the sum.
  const [line, authUserId] = await Promise.all([
    resolveDecisionLine(message.to),
    resolveInboundAccount(message.from),
  ]);
  const decision = line?.slug ?? null;

  const phoneDistinctId = smsAnalyticsDistinctId(message.from);
  if (typeof authUserId === 'string') {
    // An existing confirmed account never runs SMS signup, so the merge that
    // signup performs happens here: replies, receipts and opt-outs captured
    // under the phone pseudonym join the account's person.
    captureSmsSignupAlias({ authUserId, phoneDistinctId });
  }
  captureSmsEvent({
    distinctId: typeof authUserId === 'string' ? authUserId : phoneDistinctId,
    event: 'sms_inbound_received',
    properties: {
      decision,
      known_sender: authUserId === undefined ? null : authUserId !== null,
      carrier_keyword: null,
    },
    dedupeKey: `${message.messageSid}:sms_inbound_received`,
  });

  // The flush runs in `finally`: whatever rejects between here and the
  // response — the budget read, the synchronous answer, the Inngest send —
  // the captures above still reach PostHog before a frozen instance can
  // drop the batch timer.
  try {
    // Every TwiML the webhook sends is an outbound message Twilio bills, so
    // one budget covers the synchronous replies and the acknowledgments. Over
    // budget the webhook goes quiet; the event still goes to the pipeline,
    // whose own limiter drops the excess.
    const withinBudget =
      typeof authUserId === 'string' && (await allowWebhookReply(message.from));

    // A read-only command is answered here, from the webhook, as TwiML:
    // the reply reaches the member in one HTTP exchange instead of a
    // chain of Inngest invocations. The pipeline still answers every
    // mutation, every message this path returns null for, and every
    // message whose line lookup failed — a failure must not read as an
    // unassigned number, or SHOW would answer with the wrong decision.
    const syncReply =
      typeof authUserId === 'string' && withinBudget && line !== undefined
        ? await answerReadCommand({
            keyword,
            argument,
            body: message.body,
            line,
            authUserId,
          })
        : null;

    if (syncReply !== null) {
      logger.info('Twilio inbound message answered from the webhook', {
        messageSid: message.messageSid,
        keyword,
      });
      // The pipeline never runs for this message, so its parse and reply
      // captures happen here. The reply status says TwiML was returned, not
      // that Twilio delivered it; the dedupe uuid absorbs Twilio retries.
      captureSmsEvent({
        distinctId: typeof authUserId === 'string' ? authUserId : null,
        event: 'sms_command_parsed',
        properties: {
          keyword: keyword ?? 'free_text',
          has_argument: argument !== null,
          decision,
        },
        dedupeKey: `${message.messageSid}:sms_command_parsed`,
      });
      captureSmsEvent({
        distinctId: typeof authUserId === 'string' ? authUserId : null,
        event: 'sms_reply_sent',
        properties: {
          purpose: 'answer an SMS command',
          status: 'twiml_returned',
          retryable: null,
          reason: null,
          provider_message_id: null,
        },
        dedupeKey: `${message.messageSid}:sms_reply_sent`,
      });
      return { status: 200, body: syncReply };
    }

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
    // When the kill switch is off or unreadable, the pipeline sends nothing,
    // so no ack goes out. The cached read can lag a switch-off by its 60s TTL.
    const acknowledge =
      typeof authUserId === 'string' &&
      withinBudget &&
      slowCommand &&
      (await isServerFeatureEnabled({
        key: SMS_COMMANDS_FEATURE_FLAG,
        distinctId: 'server',
      }));

    return {
      status: 200,
      body: acknowledge ? COMMAND_ACK_TWIML : EMPTY_TWIML,
    };
  } finally {
    scheduleSmsAnalyticsFlush();
  }
};

// One flush covers every capture of this webhook call. On Vercel the flush
// runs after the response, off the reply's latency; elsewhere (local dev,
// tests) there is no request context and the already-started flush settles
// on its own while the batch interval backstops it.
const scheduleSmsAnalyticsFlush = (): void => {
  try {
    waitUntil(flushSmsAnalytics());
  } catch {
    // flushSmsAnalytics never rejects; only waitUntil itself can throw.
  }
};

// The keywords whose replies write nothing, so the webhook can answer
// them without the pipeline. Texted proposal codes are picks; free text
// without codes is an address or help, and only help is read-only.
// Deliberately absent, because their writes must stay behind the
// pipeline's per-sender queue and per-MessageSid event id:
// - PROPOSALS and MORE retarget the chat session and advance its page
//   cursor (a synchronous browse could land ahead of queued picks and
//   steer them to the wrong decision; a Twilio retry could advance the
//   cursor twice and skip a page).
// - LIST and DONE summarize the draft through getDraftPicks, whose
//   cleanup rewrites the draft when a picked proposal was deleted, and
//   that rewrite can erase a concurrently queued pick.
const READ_KEYWORDS: ReadonlySet<SmsKeyword> = new Set([
  'show',
  'info',
  'info-help',
]);

const escapeXml = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const toTwiml = (bodies: string[]): string =>
  `<Response>${bodies
    .map((body) => `<Message>${escapeXml(body)}</Message>`)
    .join('')}</Response>`;

// true while the sender's fixed window holds budget. `disabled` means this
// deployment runs no Redis (local, tests), where an unmetered sync reply
// costs nothing; a Redis that answers strangely fails closed, back to the
// pipeline and its own limiter, so no reply is lost.
const allowWebhookReply = async (from: string): Promise<boolean> => {
  const counted = await incrementWithStatus({
    key: `sms-webhook-rate/${from}`,
    ttlSeconds: SMS_RATE_LIMIT_WINDOW_SECONDS,
  });
  if (counted.status === 'disabled') {
    return true;
  }
  if (counted.status !== 'ok') {
    return false;
  }
  if (counted.count === SMS_RATE_LIMIT_PER_NUMBER + 1) {
    // Logged once per window; the number itself is personal data.
    logger.warn('Webhook SMS replies rate limited for a number');
  }
  return counted.count <= SMS_RATE_LIMIT_PER_NUMBER;
};

// null sends the message through the Inngest pipeline instead.
const answerReadCommand = async ({
  keyword,
  argument,
  body,
  line: foundLine,
  authUserId,
}: {
  keyword: SmsKeyword | null;
  argument: string | null;
  body: string;
  line: DecisionLine;
  authUserId: string;
}): Promise<string | null> => {
  const readOnly =
    keyword === null
      ? parseProposalCodes(body) === null
      : READ_KEYWORDS.has(keyword);
  if (!readOnly) {
    return null;
  }
  try {
    const enabled = await isServerFeatureEnabled({
      key: SMS_COMMANDS_FEATURE_FLAG,
      distinctId: 'server',
    });
    if (!enabled) {
      return null;
    }
    if (keyword === 'info-help') {
      return toTwiml(composeSmsCommandListReply().bodies);
    }
    const line = foundLine
      ? {
          id: foundLine.id,
          slug: foundLine.slug,
          instanceId: foundLine.instanceId,
        }
      : null;
    const prepared = await prepareSmsCommand({
      keyword,
      argument,
      body,
      account: { authUserId },
      line,
    });
    if (!prepared) {
      return null;
    }
    const composed = composeSmsCommandReply({
      keyword,
      argument,
      line,
      prepared,
    });
    if (!composed) {
      return null;
    }
    if (composed.cursor) {
      // A reply that moves the page cursor is not read-only; only the
      // pipeline may write session state (see READ_KEYWORDS).
      return null;
    }
    return toTwiml(composed.bodies);
  } catch (error) {
    logger.error('Webhook SMS reply failed, falling back to the pipeline', {
      error,
    });
    return null;
  }
};

type DecisionLine = Awaited<ReturnType<typeof findDecisionPhoneNumber>> | null;

// The one line read of the webhook: the analytics decision label and the
// synchronous reply both work from this result. `null` means the number
// has no decision line; `undefined` means the lookup failed, so whether a
// line exists is unknown, and only the pipeline, which resolves the line
// itself, may answer.
const resolveDecisionLine = async (
  to: string,
): Promise<DecisionLine | undefined> => {
  if (!to) {
    return null;
  }
  try {
    return await findDecisionPhoneNumber({ phone: to });
  } catch (error) {
    logger.error('Could not resolve the decision line for an inbound SMS', {
      error,
    });
    return undefined;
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
