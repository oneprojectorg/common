import {
  aliasSmsSignup,
  smsAnalyticsDistinctId,
  trackSmsEvent,
} from '@op/analytics/sms';
import {
  type PhoneNumber,
  type PhoneSignupConfirmation,
  type PhoneSignupState,
  confirmPhoneSignupCode,
  createConfirmedPhoneAccount,
  discardUnconfirmedPhoneSignup,
  findDecisionPhoneNumber,
  formatSmsLanguageMenu,
  getPhoneSignupState,
  isServerFeatureEnabled,
  parsePhoneNumber,
  parseProposalCodes,
  PHONE_SIGNUP_REPLY_WINDOW_MINUTES,
  recordPhoneSignupConsent,
  requestPhoneSignupCode,
} from '@op/common';
import { AUTH_SMS_OTP_LENGTH } from '@op/core';
import { SMS_COMMANDS_FEATURE_FLAG } from '@op/core/sms';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';
import type { GetStepTools } from 'inngest';

import { remainingReplyWindow } from './replyWindow';
import { smsNumberRateLimit, smsNumberThrottle } from './smsInboundLimits';
import {
  INVALID_PHONE_RESULT,
  SMS_UNAVAILABLE_RESULT,
  createTextSender,
  parseInboundNumber,
} from './smsReply';

const SMS_SIGNUP_FEATURE_FLAG = 'sms-signup';
const MAX_REPLY_ATTEMPTS = 3;
const REPLY_WINDOW_MS = PHONE_SIGNUP_REPLY_WINDOW_MINUTES * 60_000;
const HELP_MESSAGE =
  "This number cannot sign you up. Text your group's decision number to get started. Reply STOP to unsubscribe. Msg&Data Rates May Apply.";
const CONSENT_MESSAGE =
  'Reply with the code we just texted you to create your Common account. By replying you agree to our Terms of Service and Privacy Policy.';
const WELCOME_BASE =
  'Welcome to Common! By continuing you agree to our Terms of Service and Privacy Policy. Reply STOP to unsubscribe. Msg&Data Rates May Apply.';
const welcomeMessage = (replaying: boolean, onDecisionLine: boolean): string =>
  replaying
    ? WELCOME_BASE
    : onDecisionLine
      ? `${WELCOME_BASE}\nText VOTE to register.`
      : `${WELCOME_BASE}\nText SHOW to see your decisions.`;
const { smsInboundReceived } = Events;

type InboundSms = ReturnType<typeof smsInboundReceived.schema.parse>;
type StepTools = GetStepTools<typeof inngest>;
type TextSender = NonNullable<ReturnType<typeof createTextSender>>;

type ConfirmationOutcome =
  | Extract<PhoneSignupConfirmation, { status: 'confirmed' }>
  | { status: 'timed_out' }
  | { status: 'exhausted' };

type SignupContext = {
  flagEnabled: boolean;
  state: PhoneSignupState | null;
  line: Awaited<ReturnType<typeof findDecisionPhoneNumber>> | null;
  requireLine?: boolean;
  sawConsentTerms?: boolean;
};

type ConfirmedAccount = { authUserId: string; profileId: string | null };

export const handleUnknownSmsSignup = inngest.createFunction(
  {
    id: 'handleUnknownSmsSignup',
    rateLimit: smsNumberRateLimit('event.data.from'),
    throttle: smsNumberThrottle('event.data.from'),
    // Steps of two runs for one number never execute at once, so a step that
    // re-reads the signup state sees every write the other run made.
    concurrency: { key: 'event.data.from', limit: 1 },
  },
  // A confirmed number's texts never start this function; the webhook stamps
  // the account on the event. An event without the field still triggers it.
  { event: smsInboundReceived.name, if: 'event.data.authUserId == null' },
  async ({ event, step }) => {
    const inbound = smsInboundReceived.schema.parse(event.data);

    logger.info('SMS Signup trigger');

    const to = parseInboundNumber(inbound.from, 'signup');
    const context = await resolveSignupContext({
      step,
      to,
      inboundTo: inbound.to,
    });

    if (!context.flagEnabled) {
      logger.info('SMS signup feature flag is disabled, skipping');
      return { message: 'sms signup disabled' };
    }

    if (!to || !context.state) {
      return INVALID_PHONE_RESULT;
    }

    const { state, line } = context;

    if (state.status === 'confirmed') {
      return handleConfirmedNumber({ step, inbound, account: state });
    }

    if (state.status === 'attempt_in_progress') {
      logger.info(
        'Inbound SMS is a reply to a signup attempt still in its window, skipping',
        { codeSentAt: state.codeSentAt },
      );
      return { message: 'signup attempt in progress, skipped' };
    }

    const sendText = createTextSender({
      step,
      to,
      from: line ? parsePhoneNumber(line.phone) : undefined,
      purpose: 'start SMS signup',
    });

    if (!sendText) {
      return SMS_UNAVAILABLE_RESULT;
    }

    if (!line && context.requireLine) {
      return sendHelpReply(sendText);
    }

    await step.run('track-signup-started', () =>
      trackSmsEvent({
        distinctId: smsAnalyticsDistinctId(to),
        event: 'sms_signup_started',
        properties: { decision: line?.slug ?? null },
      }),
    );

    const account = await resolveSignupAccount({
      step,
      to,
      sendText,
      requireLine: context.requireLine === true,
    });

    if (account.status === 'already_confirmed') {
      return forwardToConfirmedAccount({ step, inbound, account });
    }

    if (account.status === 'aborted') {
      return account.reply;
    }

    const { authUserId } = account;

    // The alias merges the pre-signup pseudonym into the account's person,
    // so the funnel stitches across account creation.
    await step.run('track-signup-completed', async () => {
      await aliasSmsSignup({
        authUserId,
        phoneDistinctId: smsAnalyticsDistinctId(to),
      });
      await trackSmsEvent({
        distinctId: authUserId,
        event: 'sms_signup_completed',
        properties: { decision: line?.slug ?? null },
      });
    });

    const sawConsentTerms = context.sawConsentTerms === true;

    const confirmedAccount = await step.run(
      'record-signup-consent',
      async () => {
        const [profileId, commandsEnabled] = await Promise.all([
          sawConsentTerms
            ? recordPhoneSignupConsent({ authUserId })
            : getPhoneSignupState({ phone: to }).then((confirmedState) =>
                confirmedState.status === 'confirmed'
                  ? confirmedState.profileId
                  : null,
              ),
          isServerFeatureEnabled({
            key: SMS_COMMANDS_FEATURE_FLAG,
            distinctId: 'server',
          }),
        ]);
        return { profileId, commandsEnabled };
      },
    );

    const firstTextIsPicks = parseProposalCodes(inbound.body ?? '') !== null;
    const replaying =
      confirmedAccount.commandsEnabled &&
      (inbound.keyword !== null || firstTextIsPicks);

    await sendWelcomeMessages({
      sendText,
      authUserId,
      welcome: welcomeMessage(
        replaying && inbound.keyword !== null,
        line !== null,
      ),
      withLanguageMenu: confirmedAccount.commandsEnabled,
    });

    if (replaying) {
      await step.sendEvent('replay-original-command', {
        name: smsInboundReceived.name,
        id: `sms-inbound-${inbound.messageSid}-replay`,
        data: { ...inbound, code: null, authUserId },
      });
    }

    logger.info('Created account from inbound SMS signup', {
      authUserId,
      profileId: confirmedAccount.profileId,
    });

    return { message: 'account created', authUserId, replayed: replaying };
  },
);

const resolveSignupContext = async ({
  step,
  to,
  inboundTo,
}: {
  step: StepTools;
  to: PhoneNumber | null;
  inboundTo: InboundSms['to'];
}) => {
  const resolved = await step.run(
    'check-known-number',
    async (): Promise<SignupContext | PhoneSignupState> => {
      const flagEnabled = await isServerFeatureEnabled({
        key: SMS_SIGNUP_FEATURE_FLAG,
        distinctId: 'server',
      });
      if (!flagEnabled || !to) {
        return {
          flagEnabled,
          state: null,
          line: null,
          requireLine: true,
          sawConsentTerms: true,
        };
      }
      const state = await getPhoneSignupState({ phone: to });
      if (state.status !== 'free') {
        return {
          flagEnabled,
          state,
          line: null,
          requireLine: true,
          sawConsentTerms: true,
        };
      }
      const line = inboundTo
        ? await findDecisionPhoneNumber({ phone: inboundTo })
        : null;
      return {
        flagEnabled,
        state,
        line,
        requireLine: true,
        sawConsentTerms: true,
      };
    },
  );

  if ('flagEnabled' in resolved) {
    return resolved;
  }

  return {
    flagEnabled: await step.run('check-feature-flag', () =>
      isServerFeatureEnabled({
        key: SMS_SIGNUP_FEATURE_FLAG,
        distinctId: 'server',
      }),
    ),
    state: resolved,
    line:
      resolved.status === 'free' && inboundTo
        ? await step.run('resolve-line', () =>
            findDecisionPhoneNumber({ phone: inboundTo }),
          )
        : null,
    requireLine: false,
    sawConsentTerms: false,
  };
};

const handleConfirmedNumber = async ({
  step,
  inbound,
  account,
}: {
  step: StepTools;
  inbound: InboundSms;
  account: ConfirmedAccount;
}) => {
  if (inbound.authUserId !== null) {
    logger.info('Inbound SMS from a known number, skipping signup flow', {
      profileId: account.profileId,
    });
    return { message: 'known number, skipped' };
  }
  return forwardToConfirmedAccount({ step, inbound, account });
};

// The webhook saw no account, so handleSMSCommand skipped this text; the
// account was confirmed between receipt and this run. Forward the text with
// the account so it is answered exactly once.
const forwardToConfirmedAccount = async ({
  step,
  inbound,
  account,
}: {
  step: StepTools;
  inbound: InboundSms;
  account: ConfirmedAccount;
}) => {
  if (isBareSignupCode(inbound)) {
    logger.info('Confirmation-code reply not forwarded as a command');
    return { message: 'confirmation code, not forwarded' };
  }
  await step.sendEvent('forward-confirmed-command', {
    name: smsInboundReceived.name,
    id: `sms-inbound-${inbound.messageSid}-forward`,
    data: { ...inbound, code: null, authUserId: account.authUserId },
  });
  logger.info('Inbound SMS confirmed after receipt, forwarded', {
    profileId: account.profileId,
  });
  return { message: 'known number, forwarded' };
};

const sendHelpReply = async (sendText: TextSender) => {
  const helpResult = await sendText(
    'send-help-reply',
    'Help reply',
    HELP_MESSAGE,
  );

  if (helpResult.status === 'rejected') {
    logger.warn('Help reply permanently rejected', {
      reason: helpResult.reason,
    });
    return { message: 'help send rejected', reason: helpResult.reason };
  }

  logger.info(
    'Inbound SMS from an unknown number off any decision line, sent help',
  );
  return { message: 'help sent' };
};

const resolveSignupAccount = async ({
  step,
  to,
  sendText,
  requireLine,
}: {
  step: StepTools;
  to: PhoneNumber;
  sendText: TextSender;
  requireLine: boolean;
}) => {
  if (!requireLine) {
    const flow = await confirmSignupCodeOverSms({ step, to, sendText });
    return flow.status === 'confirmed'
      ? { status: 'created' as const, authUserId: flow.authUserId }
      : flow;
  }

  // Another run for this number can create the account after this run read
  // the number as free; the re-read here turns that run's text into a forward.
  const created = await step.run('create-account', async () => {
    const current = await getPhoneSignupState({ phone: to });
    if (current.status === 'confirmed') {
      return {
        status: 'already_confirmed' as const,
        authUserId: current.authUserId,
        profileId: current.profileId,
      };
    }
    return createConfirmedPhoneAccount({ phone: to });
  });

  if (created.status === 'rejected') {
    logger.warn('Could not create a confirmed phone account', {
      reason: created.reason,
    });
    return {
      status: 'aborted' as const,
      reply: { message: 'account create rejected', reason: created.reason },
    };
  }

  return created;
};

const sendWelcomeMessages = async ({
  sendText,
  authUserId,
  welcome,
  withLanguageMenu,
}: {
  sendText: TextSender;
  authUserId: string;
  welcome: string;
  withLanguageMenu: boolean;
}) => {
  const welcomeResult = await sendText(
    'send-welcome-reply',
    'Welcome message',
    welcome,
  );

  if (welcomeResult.status === 'rejected') {
    logger.warn('Welcome message permanently rejected', {
      authUserId,
      reason: welcomeResult.reason,
    });
    return;
  }

  if (!withLanguageMenu) {
    return;
  }

  // The menu rides its own send: its Arabic and Bengali force UCS-2, and
  // appended to the welcome they re-encode the whole text, which bills
  // more segments than the two sends do apart.
  const menuResult = await sendText(
    'send-language-menu',
    'Language menu',
    formatSmsLanguageMenu('en'),
  );
  if (menuResult.status === 'rejected') {
    logger.warn('Language menu permanently rejected', {
      authUserId,
      reason: menuResult.reason,
    });
  }
};

const DIGITS_ONLY = /^\d+$/;
const isBareSignupCode = (text: {
  keyword: string | null;
  body: string | null;
}): boolean => {
  const body = text.body?.trim() ?? '';
  return (
    text.keyword === null &&
    body.length === AUTH_SMS_OTP_LENGTH &&
    DIGITS_ONLY.test(body)
  );
};

const confirmSignupCodeOverSms = async ({
  step,
  to,
  sendText,
}: {
  step: GetStepTools<typeof inngest>;
  to: PhoneNumber;
  sendText: NonNullable<ReturnType<typeof createTextSender>>;
}) => {
  const discardAbandonedSignup = (codeSentNoLaterThan: number) =>
    step.run('discard-abandoned-signup', () =>
      discardUnconfirmedPhoneSignup({
        phone: to,
        codeSentNoLaterThan: new Date(codeSentNoLaterThan),
      }),
    );

  const codeRequest = await step.run('request-signup-code', () =>
    requestPhoneSignupCode({ phone: to }),
  );

  if (codeRequest.status === 'rejected') {
    logger.warn('GoTrue refused to send a signup code, aborting signup', {
      reason: codeRequest.reason,
    });
    return {
      status: 'aborted' as const,
      reply: { message: 'code send rejected', reason: codeRequest.reason },
    };
  }

  const codeSentAt = await step.run('read-code-sent-at', async () => {
    const attempt = await getPhoneSignupState({ phone: to });
    return attempt.status === 'attempt_in_progress'
      ? attempt.codeSentAt.getTime()
      : Date.now();
  });

  const consentResult = await sendText(
    'send-consent-request',
    'Consent request',
    CONSENT_MESSAGE,
  );

  if (consentResult.status === 'rejected') {
    logger.warn('Consent request permanently rejected, aborting signup', {
      reason: consentResult.reason,
    });
    const discard = await discardAbandonedSignup(codeSentAt);
    return {
      status: 'aborted' as const,
      reply: {
        message: 'consent send rejected',
        reason: consentResult.reason,
        discard: discard.status,
      },
    };
  }

  const replyDeadline = await step.run(
    'start-reply-window',
    () => Date.now() + REPLY_WINDOW_MS,
  );

  const awaitConfirmation = async (
    attempt: number,
  ): Promise<ConfirmationOutcome> => {
    if (attempt > MAX_REPLY_ATTEMPTS) {
      return { status: 'exhausted' };
    }

    const reply = await step.waitForEvent(`wait-for-confirmation-${attempt}`, {
      event: smsInboundReceived.name,
      match: 'data.from',
      timeout: remainingReplyWindow(replyDeadline),
    });

    if (!reply) {
      return { status: 'timed_out' };
    }

    const { code } = smsInboundReceived.schema.parse(reply.data);

    if (!code) {
      logger.info('Reply did not look like a signup code', { attempt });
      return awaitConfirmation(attempt + 1);
    }

    const confirmation = await step.run(`confirm-signup-code-${attempt}`, () =>
      confirmPhoneSignupCode({ phone: to, token: code }),
    );

    if (confirmation.status === 'rejected') {
      logger.info('GoTrue rejected the signup code', {
        attempt,
        reason: confirmation.reason,
      });
      return awaitConfirmation(attempt + 1);
    }

    return confirmation;
  };

  const outcome = await awaitConfirmation(1);

  if (outcome.status === 'timed_out') {
    logger.info('No confirmation reply received in time');
    const discard = await discardAbandonedSignup(codeSentAt);
    return {
      status: 'aborted' as const,
      reply: {
        message: 'timed out waiting for confirmation',
        discard: discard.status,
      },
    };
  }

  if (outcome.status === 'exhausted') {
    logger.info('No valid signup code in the allowed replies', {
      attempts: MAX_REPLY_ATTEMPTS,
    });
    const discard = await discardAbandonedSignup(codeSentAt);
    return {
      status: 'aborted' as const,
      reply: {
        message: 'code not confirmed',
        attempts: MAX_REPLY_ATTEMPTS,
        discard: discard.status,
      },
    };
  }

  return { status: 'confirmed' as const, authUserId: outcome.authUserId };
};
