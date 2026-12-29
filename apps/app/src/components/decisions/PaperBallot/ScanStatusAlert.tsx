'use client';

import { formatDate } from '@/utils/formatting';
import type { ExternalBallotScanDetail } from '@op/common/client';
import { Alert, AlertDescription, AlertTitle } from '@op/sense/Alert';
import { useLocale } from 'next-intl';
import { LuCircleAlert } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { formatBallotSheetNumber } from './ballotSheetNumber';
import {
  ASIDE_REASON_MESSAGE_KEYS,
  getScanIssueMessageKeys,
} from './externalBallotScanCopy';
import type { ReadingDraftProblem } from './readingDraft';

const PROBLEM_MESSAGE_KEYS = {
  sheetNumber: 'issueSheetNumberDigits',
  twoCircles: 'issueTwoCircles',
  sameProposalTwice: 'issueSameProposalTwice',
  tooManyChoices: 'issueTooManyChoices',
} as const satisfies Record<ReadingDraftProblem, string>;

/**
 * What the admin should know about a scan before counting it: the problems
 * found, a copy of a counted sheet, or why it was set aside. A live region, so
 * a correction that clears a problem is announced.
 */
export const ScanStatusAlert = ({
  scan,
  problems,
}: {
  scan: ExternalBallotScanDetail;
  /** The problems of the fields as the admin has them now. */
  problems: ReadingDraftProblem[];
}) => {
  return (
    <div role="status" className="contents">
      <ScanStatusAlertContent scan={scan} problems={problems} />
    </div>
  );
};

const ScanStatusAlertContent = ({
  scan,
  problems,
}: {
  scan: ExternalBallotScanDetail;
  problems: ReadingDraftProblem[];
}) => {
  const t = useTranslations('paperBallot');
  const locale = useLocale();
  const number =
    scan.ballotNumber === null
      ? ''
      : formatBallotSheetNumber(scan.ballotNumber);

  if (scan.status === 'duplicate') {
    return (
      <Alert variant="destructive" role="note">
        <LuCircleAlert aria-hidden />
        <AlertTitle>{t('duplicateTitle')}</AlertTitle>
        <AlertDescription>
          {scan.countedCopy?.countedAt
            ? t('duplicateCountedAlert', {
                number,
                date: formatDate(scan.countedCopy.countedAt, locale, {
                  month: 'short',
                  day: 'numeric',
                }),
              })
            : t('duplicateInUploadAlert', { number })}
        </AlertDescription>
      </Alert>
    );
  }

  if (scan.status === 'not_counted' || scan.status === 'removed') {
    return (
      <Alert variant="info" role="note">
        <LuCircleAlert aria-hidden />
        <AlertTitle>
          {scan.status === 'removed'
            ? t('removedTitle')
            : t(ASIDE_REASON_MESSAGE_KEYS[scan.asideReason ?? 'other'])}
        </AlertTitle>
        <AlertDescription>{t('notCountedAlert')}</AlertDescription>
      </Alert>
    );
  }

  if (scan.status === 'counted') {
    return null;
  }

  const messageKeys = [
    ...new Set([
      ...getScanIssueMessageKeys(scan),
      ...problems.map((problem) => PROBLEM_MESSAGE_KEYS[problem]),
    ]),
  ];

  if (messageKeys.length === 0) {
    return null;
  }

  return (
    <Alert variant="warning" role="note">
      <LuCircleAlert aria-hidden />
      <AlertTitle>{t('checkBeforeCountingTitle')}</AlertTitle>
      <AlertDescription>
        <ul className="list-disc ps-4">
          {messageKeys.map((key) => (
            <li key={key}>{t(key)}</li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
};
