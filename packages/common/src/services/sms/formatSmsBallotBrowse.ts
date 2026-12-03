import { clipSmsText } from './text';

const SMS_DECISION_NAME_LENGTH = 80;

export const SMS_BALLOT_PAGE_SIZE = 5;

export const SMS_BROWSE_MORE_FOOTER = `Text a proposal's number to add it to your ballot. Reply MORE for the next ${SMS_BALLOT_PAGE_SIZE}, or INFO and a number for details.`;
export const SMS_BROWSE_LAST_FOOTER =
  "Text a proposal's number to add it to your ballot, or INFO and a number for details.";
export const SMS_BROWSE_START_MESSAGE = 'Text PROPOSALS to start browsing.';
export const SMS_BROWSE_END_MESSAGE =
  "That was the last page. Text a proposal's number to add it, or PROPOSALS to start again.";
export const SMS_PROPOSALS_NEEDS_DECISION_MESSAGE =
  'Text PROPOSALS and a decision name, for example PROPOSALS columbus.';
export const SMS_INFO_NEEDS_CODE_MESSAGE =
  'Text INFO and a proposal number, for example INFO 214.';
export const SMS_INFO_NEEDS_DECISION_MESSAGE =
  'Text PROPOSALS first so INFO knows which decision.';

export const formatSmsBallotPageHeading = ({
  scope,
  total,
  count,
  continued,
}: {
  scope: string;
  total: number;
  count: number;
  continued: boolean;
}): string =>
  continued
    ? `Next ${count}:`
    : `${scope} has ${total} ${total === 1 ? 'proposal' : 'proposals'}. First ${count}:`;

export const formatSmsBallotScope = ({
  termLabel,
  decisionName,
}: {
  termLabel: string | null;
  decisionName: string;
}): string => termLabel ?? clipSmsText(decisionName, SMS_DECISION_NAME_LENGTH);

export const SMS_BALLOT_UNAVAILABLE_MESSAGE =
  'That decision is not available to you. Text SHOW to list your decisions.';

export const formatSmsRegisterFirst = (
  decisionName: string,
  slug?: string | null,
): string =>
  `Text VOTE${slug ? ` ${slug}` : ''} to register for ${clipSmsText(decisionName, SMS_DECISION_NAME_LENGTH)} before browsing its proposals.`;

export const formatSmsProposalNotOnBallot = (
  code: number,
  slug?: string | null,
): string =>
  `No proposal with number ${code} is on your ballot. Text PROPOSALS${slug ? ` ${slug}` : ''} to browse the ballot.`;
