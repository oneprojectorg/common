export const SMS_BARE_KEYWORDS = [
  'agree',
  'more',
  'list',
  'done',
  'submit',
  'language',
  'info-help',
] as const;

export const SMS_ARGUMENT_KEYWORDS = [
  'show',
  'vote',
  'proposals',
  'info',
  'remove',
  'move',
] as const;

export const SMS_KEYWORDS = [
  ...SMS_BARE_KEYWORDS,
  ...SMS_ARGUMENT_KEYWORDS,
] as const;

export type SmsKeyword = (typeof SMS_KEYWORDS)[number];

export const SMS_COMMANDS_FEATURE_FLAG = 'sms-commands';

// The webhook's budget per phone number: a Redis fixed window of
// SMS_RATE_LIMIT_WINDOW_SECONDS. Over it, the webhook sends no synchronous
// reply and no ack, but it still hands the text to the pipeline, which
// replies to each run it starts.
export const SMS_RATE_LIMIT_PER_NUMBER = 100;
export const SMS_RATE_LIMIT_WINDOW_SECONDS = 60 * 60;

// The Inngest pipeline's own limiter (period '1h') drops events silently,
// so it must not bind before the webhook's budget: an ack the webhook sent
// must imply the pipeline will run. Inngest's hour does not line up with the
// webhook's fixed window, so one Inngest hour can see two full webhook
// budgets: one at the end of a window, one at the start of the next. The
// doubled budget covers that boundary. It does not cover a Redis window that
// resets mid-hour (restart, failover, flush) on top of a boundary. The
// allowance is for the signup flow's forwarded or replayed copies of a text,
// which count against the same key but not against the webhook's window.
// The cost: past the webhook's budget, the pipeline still sends a paid
// reply for each text, up to this limit.
const SMS_PIPELINE_FORWARD_ALLOWANCE = 10;
export const SMS_PIPELINE_RATE_LIMIT_PER_NUMBER =
  SMS_RATE_LIMIT_PER_NUMBER * 2 + SMS_PIPELINE_FORWARD_ALLOWANCE;

export const SMS_CARRIER_KEYWORD_TYPES = ['STOP', 'START', 'HELP'] as const;

export type SmsCarrierKeyword = (typeof SMS_CARRIER_KEYWORD_TYPES)[number];

export const SMS_CARRIER_KEYWORDS: Record<
  SmsCarrierKeyword,
  ReadonlyArray<string>
> = {
  STOP: [
    'stop',
    'stopall',
    'unsubscribe',
    'cancel',
    'end',
    'quit',
    'revoke',
    'optout',
  ],
  START: ['start', 'unstop'],
  HELP: ['help'],
};
