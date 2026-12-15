'use client';

import { useTranslations } from '@/lib/i18n';

import type { ProposalFilterExtraTab } from '../ProposalFilterTabs';
import { usePaperBallots } from './PaperBallotsProvider';
import { PrintedBallotBatches } from './PrintedBallotBatches';

const PAPER_BALLOTS_TAB_ID = 'paper-ballots';

/** The "Paper ballots" tab of a proposal list, or undefined where the reader cannot print. */
export const usePaperBallotsTab = (): ProposalFilterExtraTab | undefined => {
  const t = useTranslations('paperBallot');
  const paperBallots = usePaperBallots();

  if (!paperBallots) {
    return undefined;
  }

  return {
    id: PAPER_BALLOTS_TAB_ID,
    label: t('paperBallotsTab'),
    isSelected: paperBallots.isTabSelected,
    onSelectedChange: paperBallots.setIsTabSelected,
    panel: <PrintedBallotBatches />,
  };
};
