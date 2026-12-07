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

// The webhook's reply budget per phone number: a Redis fixed window of
// SMS_RATE_LIMIT_WINDOW_SECONDS. Each outbound reply costs money. This is
// the binding limit — over it, the webhook sends no reply and no ack.
export const SMS_RATE_LIMIT_PER_NUMBER = 100;
export const SMS_RATE_LIMIT_WINDOW_SECONDS = 60 * 60;

// The Inngest pipeline's own limiter (period '1h') drops events silently,
// so it must never bind before the webhook's budget: an ack the webhook
// already sent must imply the pipeline will run. The headroom covers the
// ways the pipeline's counter runs ahead of the webhook's. The doubled
// budget absorbs a Redis window that reset mid-hour (restart, failover,
// flush), which lets the webhook admit up to two full budgets inside one
// Inngest window; the allowance on top is for the signup flow's forwarded
// or replayed copies of a text, which count against the same key without
// the webhook counting them — without it, a reset hour spends the doubled
// budget exactly and the copies would drop acked texts.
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
