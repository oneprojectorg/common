export const formatSmsHelp = (onLine: boolean): string =>
  onLine
    ? "Sorry, we didn't understand that. Text PROPOSALS to browse the ballot, LIST to see your picks, or INFO-HELP for every command.\nReply STOP to unsubscribe."
    : "Sorry, we didn't understand that. Text SHOW to see your decisions, or SHOW and a decision name, for example SHOW columbus.\nReply STOP to unsubscribe.";

export const SMS_COMMAND_LIST_MESSAGE = [
  'Commands:',
  'SHOW [name] your decisions, or one of them',
  'VOTE [name] register to vote',
  'AGREE confirm your registration',
  'PROPOSALS [name] browse the ballot',
  'MORE next page',
  'INFO [number] one proposal',
  'LIST your picks',
  'MOVE [number] [position] reorder a pick',
  'REMOVE [number] drop a pick',
  'DONE review your ballot',
  'SUBMIT cast it',
  'LANGUAGE choose your language',
  'INFO-HELP this list',
  'Reply STOP to unsubscribe.',
].join('\n');
