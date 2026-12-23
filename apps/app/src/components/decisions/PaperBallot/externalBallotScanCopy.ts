import type {
  CountedExternalBallotScans,
  ExternalBallotScanSummary,
} from '@op/common/client';

export type ExternalBallotScanStatus = ExternalBallotScanSummary['status'];
export type ExternalBallotAsideReason = NonNullable<
  ExternalBallotScanSummary['asideReason']
>;
type CountRefusal = CountedExternalBallotScans['refused'][number]['reason'];

/**
 * The problem codes the reader (`@op/ballot-reader`) and the ballot rules
 * report on a scan. The reader owns this list; it is repeated here only to
 * give each code its words. A code missing here reads as `issueUnknown`.
 */
export const EXTERNAL_BALLOT_READER_ISSUES = [
  'corners_not_found',
  'qr_unreadable',
  'wrong_decision',
  'number_unreadable',
  'number_uncertain',
  'number_not_in_batch',
  'direction_mismatch',
  'too_many_choices',
  'rank_conflict',
  'over_budget',
  'ambiguous_mark',
  'stray_mark',
] as const;

type ReaderIssue = (typeof EXTERNAL_BALLOT_READER_ISSUES)[number];

const ISSUE_MESSAGE_KEYS = {
  corners_not_found: 'issueCornersNotFound',
  qr_unreadable: 'issueQrUnreadable',
  wrong_decision: 'issueWrongDecision',
  number_unreadable: 'issueNumberUnreadable',
  number_uncertain: 'issueNumberUncertain',
  number_not_in_batch: 'issueNumberNotInBatch',
  direction_mismatch: 'issueDirectionMismatch',
  too_many_choices: 'issueTooManyChoices',
  rank_conflict: 'issueRankConflict',
  over_budget: 'issueOverBudget',
  ambiguous_mark: 'issueAmbiguousMark',
  stray_mark: 'issueStrayMark',
} as const satisfies Record<ReaderIssue, string>;

export type ScanIssueMessageKey =
  | (typeof ISSUE_MESSAGE_KEYS)[ReaderIssue]
  | 'issueReadFailed'
  | 'issueUnknown';

/** Issues about the sheet number, which mark the sheet number field invalid. */
const NUMBER_ISSUES: ReadonlySet<string> = new Set<ReaderIssue>([
  'number_unreadable',
  'number_uncertain',
  'number_not_in_batch',
]);

/** Issues about the marks, which mark the choice fields invalid. */
const CHOICE_ISSUES: ReadonlySet<string> = new Set<ReaderIssue>([
  'too_many_choices',
  'rank_conflict',
  'over_budget',
  'ambiguous_mark',
  'stray_mark',
]);

const isReaderIssue = (code: string): code is ReaderIssue =>
  Object.hasOwn(ISSUE_MESSAGE_KEYS, code);

/**
 * The messages that explain a scan's issues, one per distinct message, in the
 * order the reader reported them. A scan the reader gave up on says so first.
 */
export const getScanIssueMessageKeys = ({
  status,
  issues,
}: Pick<
  ExternalBallotScanSummary,
  'status' | 'issues'
>): ScanIssueMessageKey[] => {
  const keys: ScanIssueMessageKey[] =
    status === 'failed' ? ['issueReadFailed'] : [];

  for (const code of issues) {
    keys.push(isReaderIssue(code) ? ISSUE_MESSAGE_KEYS[code] : 'issueUnknown');
  }

  return [...new Set(keys)];
};

export const hasSheetNumberIssue = (issues: string[]) =>
  issues.some((code) => NUMBER_ISSUES.has(code));

export const hasChoiceIssue = (issues: string[]) =>
  issues.some((code) => CHOICE_ISSUES.has(code));

export const COUNT_REFUSAL_MESSAGE_KEYS = {
  ballots_unavailable: 'refusalBallotsUnavailable',
  not_found: 'refusalNotFound',
  already_counted: 'refusalAlreadyCounted',
  duplicate: 'refusalDuplicate',
  not_countable: 'refusalNotCountable',
  no_batch: 'refusalNoBatch',
  phase_closed: 'refusalPhaseClosed',
  rules_changed: 'refusalRulesChanged',
  invalid_selection: 'refusalInvalidSelection',
  over_budget: 'refusalOverBudget',
  failed: 'refusalFailed',
} as const satisfies Record<CountRefusal, string>;

/** The reasons to set a sheet aside, in the order the admin picks from. */
export const ASIDE_REASON_MESSAGE_KEYS = {
  blank: 'asideReasonBlank',
  unreadable: 'asideReasonUnreadable',
  not_a_ballot: 'asideReasonNotABallot',
  wrong_sheet: 'asideReasonWrongSheet',
  other: 'asideReasonOther',
} as const satisfies Record<ExternalBallotAsideReason, string>;

export const ASIDE_REASONS = Object.keys(ASIDE_REASON_MESSAGE_KEYS).filter(
  (reason): reason is ExternalBallotAsideReason =>
    Object.hasOwn(ASIDE_REASON_MESSAGE_KEYS, reason),
);

type StatusBadgeVariant =
  | 'secondary'
  | 'success'
  | 'warning'
  | 'destructive'
  | 'outline';

export const SCAN_STATUS_BADGES = {
  pending: { key: 'statusReading', variant: 'secondary' },
  reading: { key: 'statusReading', variant: 'secondary' },
  ready: { key: 'statusReady', variant: 'success' },
  needs_review: { key: 'statusNeedsReview', variant: 'warning' },
  failed: { key: 'statusFailed', variant: 'warning' },
  duplicate: { key: 'statusDuplicate', variant: 'destructive' },
  not_counted: { key: 'statusNotCounted', variant: 'outline' },
  counted: { key: 'statusCounted', variant: 'success' },
  removed: { key: 'statusRemoved', variant: 'outline' },
} as const satisfies Record<
  ExternalBallotScanStatus,
  { key: string; variant: StatusBadgeVariant }
>;

/** The tabs of an upload and the statuses each one lists. */
export const SCAN_TABS = {
  all: [
    'pending',
    'reading',
    'ready',
    'needs_review',
    'failed',
    'duplicate',
    'not_counted',
    'counted',
  ],
  needsReview: ['needs_review', 'failed', 'duplicate'],
  ready: ['ready'],
  notCounted: ['not_counted'],
} as const satisfies Record<string, readonly ExternalBallotScanStatus[]>;

export type ScanTab = keyof typeof SCAN_TABS;

/** Not counted yet and not set aside: what still waits on the admin. */
export const UNCOUNTED_SCAN_STATUSES = [
  'pending',
  'reading',
  'ready',
  ...SCAN_TABS.needsReview,
] as const satisfies readonly ExternalBallotScanStatus[];

/** Still with the reader: no reading to show yet. */
export const isScanReading = (status: ExternalBallotScanStatus) =>
  status === 'pending' || status === 'reading';

/** Sums the counts of the given statuses. */
export const sumScanCounts = (
  byStatus: Partial<Record<ExternalBallotScanStatus, number>>,
  statuses: readonly ExternalBallotScanStatus[],
) => statuses.reduce((sum, status) => sum + (byStatus[status] ?? 0), 0);
