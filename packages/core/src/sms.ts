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

// One inbound budget per phone number, shared by the Inngest pipeline
// (period '1h') and the webhook's Redis window (3600 s). Each outbound
// reply costs money, so both enforcement points use the same numbers.
export const SMS_RATE_LIMIT_PER_NUMBER = 100;
export const SMS_RATE_LIMIT_WINDOW_SECONDS = 60 * 60;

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
