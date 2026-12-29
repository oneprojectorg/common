'use client';

import type { ExternalBallotScanSummary } from '@op/common/client';

import { useTranslations } from '@/lib/i18n';

import { formatBallotSheetNumber } from './ballotSheetNumber';

/** "Sheet 000127", or that its number was not read: a scan's heading. */
export const useSheetHeading = (ballotNumber: number | null) => {
  const t = useTranslations('paperBallot');

  return ballotNumber === null
    ? t('sheetUnreadHeading')
    : t('sheetHeading', { number: formatBallotSheetNumber(ballotNumber) });
};

/** A scan's sheet number in a list, or that it was not read. */
export const SheetNumberText = ({
  ballotNumber,
}: {
  ballotNumber: number | null;
}) => {
  const t = useTranslations('paperBallot');

  return ballotNumber === null
    ? t('sheetNotRead')
    : formatBallotSheetNumber(ballotNumber);
};

/** A scan's category in a list, isolated as user text. */
export const CategoryText = ({
  categoryName,
}: Pick<ExternalBallotScanSummary, 'categoryName'>) => {
  const t = useTranslations();

  return categoryName ? <bdi>{categoryName}</bdi> : t('None');
};

/** A scan's first choice in a list: "3. Title", isolated as user text. */
export const FirstChoiceText = ({
  firstChoice,
}: Pick<ExternalBallotScanSummary, 'firstChoice'>) => {
  const t = useTranslations();

  return firstChoice ? (
    <>
      <span className="tabular-nums">{firstChoice.shortCode}.</span>{' '}
      <bdi>{firstChoice.title}</bdi>
    </>
  ) : (
    t('None')
  );
};
