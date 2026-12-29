'use client';

import { trpc } from '@op/api/client';
import type {
  CountedExternalBallotScans,
  ExternalBallotScanDetail,
} from '@op/common/client';
import { logger } from '@op/logging/client';
import { useState } from 'react';

import type { ExternalBallotAsideReason } from './externalBallotScanCopy';
import {
  type ReadingDraft,
  getInitialReadingDraft,
  getReadingDraftProblems,
  getReadingDraftReview,
  isReadingDraftChanged,
} from './readingDraft';

export type CountRefusal =
  CountedExternalBallotScans['refused'][number]['reason'];

export type CountOutcome =
  | { status: 'counted' }
  | { status: 'refused'; reason: CountRefusal }
  | { status: 'failed' };

/**
 * The admin's edits of one scan and the writes that act on it. Key the caller
 * on the scan, so the fields start again from each scan's reading.
 */
export const useScanReview = ({
  processInstanceId,
  scan,
  hasCategories,
}: {
  processInstanceId: string;
  scan: ExternalBallotScanDetail;
  hasCategories: boolean;
}) => {
  const utils = trpc.useUtils();
  const [draft, setDraft] = useState<ReadingDraft>(() =>
    getInitialReadingDraft(scan),
  );
  const review = trpc.decision.reviewExternalBallotScan.useMutation();
  const count = trpc.decision.countExternalBallotScans.useMutation({
    // A counted sheet is a vote: the proposal lists show its count.
    onSuccess: () => utils.decision.listProposals.invalidate(),
  });
  const setAside = trpc.decision.setExternalBallotScanAside.useMutation();
  const restore = trpc.decision.restoreExternalBallotScan.useMutation();
  const remove = trpc.decision.removeExternalBallotScan.useMutation();
  const problems = getReadingDraftProblems(draft, scan);
  const isChanged = isReadingDraftChanged(draft, getInitialReadingDraft(scan));

  /** Saves the fields when the admin changed them; false when that failed. */
  const saveChanges = async () => {
    if (!isChanged || problems.length > 0) {
      return !isChanged;
    }

    try {
      await review.mutateAsync({
        scanId: scan.id,
        review: getReadingDraftReview({ draft, scan, hasCategories }),
      });
      return true;
    } catch (error) {
      logger.error('Could not save the paper ballot review', { error });
      return false;
    }
  };

  const countScan = async (): Promise<CountOutcome> => {
    if (!(await saveChanges())) {
      return { status: 'failed' };
    }

    try {
      const result = await count.mutateAsync({
        processInstanceId,
        scanIds: [scan.id],
      });
      const [refused] = result.refused;

      return refused
        ? { status: 'refused', reason: refused.reason }
        : { status: 'counted' };
    } catch (error) {
      logger.error('Could not count the paper ballot', { error });
      return { status: 'failed' };
    }
  };

  const onWriteError = (error: unknown) =>
    logger.error('Could not change the paper ballot', { error });

  return {
    draft,
    setDraft,
    problems,
    isChanged,
    isPending:
      review.isPending ||
      count.isPending ||
      setAside.isPending ||
      restore.isPending ||
      remove.isPending,
    hasWriteFailed: setAside.isError || restore.isError || remove.isError,
    saveChanges,
    countScan,
    setAside: (reason: ExternalBallotAsideReason) =>
      setAside.mutate({ scanId: scan.id, reason }, { onError: onWriteError }),
    restore: () =>
      restore.mutate({ scanId: scan.id }, { onError: onWriteError }),
    remove: () => remove.mutate({ scanId: scan.id }, { onError: onWriteError }),
  };
};
