import { trackSmsEvent } from '@op/analytics/sms';
import {
  findDecisionPhoneNumber,
  getGeocoder,
  getPhoneSignupState,
  getUserLocale,
  isServerFeatureEnabled,
  parsePhoneNumber,
  prepareSmsCommand,
  recordSmsMessage,
  translateSmsPrepared,
} from '@op/common';
import { assertNever } from '@op/core';
import { SMS_COMMANDS_FEATURE_FLAG } from '@op/core/sms';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

import {
  type SmsDeliver,
  agree,
  done,
  freeText,
  info,
  infoHelp,
  language,
  list,
  more,
  move,
  proposals,
  remove,
  show,
  submit,
  vote,
} from './smsCommandHandlers';
import {
  SMS_THROTTLE_LIMIT,
  SMS_THROTTLE_PERIOD,
  smsNumberRateLimit,
} from './smsInboundLimits';
import {
  INVALID_PHONE_RESULT,
  SMS_UNAVAILABLE_RESULT,
  createTextSender,
  parseInboundNumber,
} from './smsReply';

const { smsInboundReceived } = Events;

export const handleSMSCommand = inngest.createFunction(
  {
    id: 'handleSMSCommand',
    rateLimit: smsNumberRateLimit('event.data.from'),
    throttle: {
      limit: SMS_THROTTLE_LIMIT,
      period: SMS_THROTTLE_PERIOD,
    },
    concurrency: { key: 'event.data.from', limit: 1 },
  },
  { event: smsInboundReceived.name },
  async ({ event, step }) => {
    const {
      from,
      to: inboundTo,
      keyword,
      argument,
      body,
      messageSid,
      authUserId: accountAtReceipt,
    } = smsInboundReceived.schema.parse(event.data);

    const to = parseInboundNumber(from, 'command');

    const resolved = await step.run('resolve-context', async () => {
      const flagEnabled = await isServerFeatureEnabled({
        key: SMS_COMMANDS_FEATURE_FLAG,
        distinctId: 'server',
      });
      if (!flagEnabled || !to) {
        return { flagEnabled, account: null, line: null, prepared: null };
      }
      // The webhook resolves the account once at receipt. An event recorded
      // before the field existed falls back to a live read.
      const [state, found] = await Promise.all([
        accountAtReceipt === undefined
          ? getPhoneSignupState({ phone: to })
          : null,
        inboundTo ? findDecisionPhoneNumber({ phone: inboundTo }) : null,
      ]);
      const accountId =
        accountAtReceipt === undefined
          ? state?.status === 'confirmed'
            ? state.authUserId
            : null
          : accountAtReceipt;
      const chatLine = found
        ? { id: found.id, slug: found.slug, instanceId: found.instanceId }
        : null;
      // Inside resolve-context to spare a step boundary; the provider sid
      // makes the write idempotent when the step retries. A log failure must
      // not fail the command.
      await recordSmsMessage({
        direction: 'inbound',
        body: body ?? [keyword, argument].filter(Boolean).join(' '),
        phoneNumberId: chatLine?.id ?? null,
        authUserId: accountId,
        counterpartE164: to,
        providerSid: messageSid,
      }).catch((error: unknown) => {
        logger.error('Inbound SMS could not be logged', { error });
      });
      // The reply language. A missing users row degrades to English rather
      // than failing the whole command.
      const locale = accountId
        ? await getUserLocale({ authUserId: accountId }).catch(
            () => 'en' as const,
          )
        : 'en';
      const read = accountId
        ? await prepareSmsCommand({
            keyword,
            argument,
            body,
            account: { authUserId: accountId },
            line: chatLine,
          })
        : null;
      const prepared = read
        ? await translateSmsPrepared({ prepared: read, locale })
        : null;
      if (accountId) {
        // Captured inside the step to spare a boundary; the dedupe uuid keeps
        // the count at one per inbound text when the step itself retries.
        await trackSmsEvent({
          distinctId: accountId,
          event: 'sms_command_parsed',
          properties: {
            keyword: keyword ?? 'free_text',
            has_argument: argument !== null,
            decision: chatLine?.slug ?? null,
          },
          dedupeKey: `${messageSid}:sms_command_parsed`,
        });
      }
      return {
        flagEnabled,
        account: accountId ? { authUserId: accountId, locale } : null,
        line: found
          ? {
              id: found.id,
              phone: found.phone,
              slug: found.slug,
              instanceId: found.instanceId,
            }
          : null,
        prepared,
      };
    });

    if (!resolved.flagEnabled) {
      logger.info('SMS commands feature flag is disabled, skipping');
      return { message: 'sms commands disabled' };
    }

    if (!to) {
      return INVALID_PHONE_RESULT;
    }

    const { account, line } = resolved;

    if (!account) {
      logger.info('SMS command from a number with no account, skipping', {
        keyword,
      });
      return { message: 'unknown number, skipped' };
    }

    const text = createTextSender({
      step,
      to,
      from: line ? parsePhoneNumber(line.phone) : undefined,
      purpose: 'answer an SMS command',
      context: { keyword, onLine: line !== null },
      distinctId: account.authUserId,
      phoneNumberId: line?.id ?? null,
    });

    if (!text) {
      return SMS_UNAVAILABLE_RESULT;
    }

    const deliver: SmsDeliver = async (stepId, label, message) => {
      const sent = await text(stepId, label, message);
      if (sent.status !== 'rejected') {
        return null;
      }
      logger.warn('SMS command reply permanently rejected', {
        keyword,
        reason: sent.reason,
      });
      return { message: 'reply rejected', reason: sent.reason };
    };

    const context = {
      step,
      account,
      argument,
      body,
      line: line
        ? { id: line.id, slug: line.slug, instanceId: line.instanceId }
        : null,
      deliver,
      geocode: getGeocoder(),
      // An event replayed against a resolve-context memoized before the
      // field existed carries no prepared reads.
      prepared: resolved.prepared ?? null,
    };

    switch (keyword) {
      case null:
        return freeText(context);
      case 'show':
        return show(context);
      case 'vote':
        return vote(context);
      case 'agree':
        return agree(context);
      case 'proposals':
        return proposals(context);
      case 'more':
        return more(context);
      case 'info':
        return info(context);
      case 'info-help':
        return infoHelp(context);
      case 'language':
        return language(context);
      case 'list':
        return list(context);
      case 'done':
        return done(context);
      case 'submit':
        return submit(context);
      case 'remove':
        return remove(context);
      case 'move':
        return move(context);
      default:
        return assertNever(keyword);
    }
  },
);
