import type { ExternalBallotScanDetail } from '@op/common/client';
import type { ExternalBallotReview } from '@op/types/externalBallotScan';

import { formatBallotSheetNumber } from './ballotSheetNumber';

/** The review fields as the admin edits them. */
export interface ReadingDraft {
  sheetNumber: string;
  /** Empty for no category. */
  categoryId: string;
  /**
   * A ranked ballot: the proposal chosen in each rank column, first rank
   * first; empty for no choice, `TWO_CIRCLES` where the reader found two.
   */
  ranks: string[];
  /** An unranked ballot: the proposals marked. */
  marked: string[];
}

export type ReadingDraftProblem =
  | 'sheetNumber'
  | 'twoCircles'
  | 'sameProposalTwice'
  | 'tooManyChoices';

/** A rank column where the reader found two filled circles. */
export const TWO_CIRCLES = 'two-circles';

const SHEET_NUMBER = /^\d{6}$/;

/** The fields as the scan stands: the admin's review over the reading. */
export const getInitialReadingDraft = (
  scan: ExternalBallotScanDetail,
): ReadingDraft => {
  const snapshot = scan.batch?.snapshot;
  const reviewedCategory = scan.review?.taxonomyTermId;
  const categoryId =
    reviewedCategory === undefined
      ? (scan.batch?.taxonomyTermId ?? '')
      : (reviewedCategory ?? '');

  return {
    sheetNumber:
      scan.ballotNumber === null
        ? ''
        : formatBallotSheetNumber(scan.ballotNumber),
    categoryId,
    ranks: snapshot?.isRanked
      ? Array.from({ length: snapshot.rankCount }, (_, index) => {
          const inRank = scan.choices.filter(
            (choice) => choice.rank === index + 1,
          );

          if (inRank.length > 1) {
            return TWO_CIRCLES;
          }

          return inRank[0]?.proposalId ?? '';
        })
      : [],
    marked: snapshot?.isRanked
      ? []
      : scan.choices.map((choice) => choice.proposalId),
  };
};

/** What keeps the fields from being counted as they are. */
export const getReadingDraftProblems = (
  draft: ReadingDraft,
  scan: ExternalBallotScanDetail,
): ReadingDraftProblem[] => {
  const problems: ReadingDraftProblem[] = [];
  const snapshot = scan.batch?.snapshot;

  if (!SHEET_NUMBER.test(draft.sheetNumber) || Number(draft.sheetNumber) < 1) {
    problems.push('sheetNumber');
  }

  if (snapshot?.isRanked) {
    const chosen = draft.ranks.filter((rank) => rank !== '');

    if (chosen.includes(TWO_CIRCLES)) {
      problems.push('twoCircles');
    }

    if (new Set(chosen).size !== chosen.length) {
      problems.push('sameProposalTwice');
    }
  } else if (snapshot && draft.marked.length > snapshot.rankCount) {
    problems.push('tooManyChoices');
  }

  return problems;
};

/** The review to save from the fields. Call it only on a draft with no problems. */
export const getReadingDraftReview = ({
  draft,
  scan,
  hasCategories,
}: {
  draft: ReadingDraft;
  scan: ExternalBallotScanDetail;
  hasCategories: boolean;
}): ExternalBallotReview => {
  const snapshot = scan.batch?.snapshot;
  const review: ExternalBallotReview = {
    sheetNumber: Number(draft.sheetNumber),
  };

  if (hasCategories) {
    review.taxonomyTermId = draft.categoryId || null;
  }

  if (snapshot) {
    review.choices = snapshot.isRanked
      ? draft.ranks.flatMap((proposalId, index) =>
          proposalId && proposalId !== TWO_CIRCLES
            ? [{ proposalId, rank: index + 1 }]
            : [],
        )
      : draft.marked.map((proposalId) => ({ proposalId, rank: null }));
  }

  return review;
};

export const isReadingDraftChanged = (
  draft: ReadingDraft,
  initial: ReadingDraft,
) => JSON.stringify(draft) !== JSON.stringify(initial);
