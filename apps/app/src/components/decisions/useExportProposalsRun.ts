'use client';

import { type RouterInput, trpc } from '@op/api/client';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';
import { useEffect, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { resolveExportRetryOutcome } from './exportRetry';
import { EXPORT_WAIT_TIMEOUT_MS } from './exportWait';

type ExportProposalsRunInput = Omit<
  RouterInput['decision']['export'],
  'processInstanceId' | 'format'
>;

export type ExportProposalsRunState =
  | {
      status: 'idle';
      isStarting: boolean;
      start: (input: ExportProposalsRunInput) => void;
    }
  | {
      status: 'running';
      isStarting: boolean;
      /** A record not read yet counts as `pending`. */
      progress: 'pending' | 'processing';
    }
  | {
      status: 'completed';
      /** Absent when signing failed. */
      signedUrl?: string;
      fileName?: string;
      /** Set when the file holds fewer proposals than the phase. */
      truncation?: { rowCount: number; total: number };
      isRetrying: boolean;
      retryDownload: () => Promise<void>;
      markTaken: () => void;
    }
  | {
      /** The status read failed, so the run's outcome is unknown. */
      status: 'unreadable';
      /** Drops the run in flight and returns to idle. */
      retry: () => void;
    };

/**
 * One admin CSV export of the current phase's non-draft proposals. The run
 * lives as long as the calling component stays mounted.
 */
export function useExportProposalsRun({
  processInstanceId,
}: {
  processInstanceId: string;
}): ExportProposalsRunState {
  const t = useTranslations();

  // Export state is cache-only, so this id is the only handle on a finished run.
  const [exportId, setExportId] = useState<string | null>(null);
  const [hasTimedOut, setHasTimedOut] = useState(false);

  const startExport = trpc.decision.export.useMutation({
    onSuccess: ({ exportId: id }) => {
      setHasTimedOut(false);
      setExportId(id);
    },
    onError: (error) => {
      logger.error('Failed to start proposals export', { error });
      toast.error(error.message || t('decisions.proposals.exportStartError'));
    },
  });

  // No polling: the workflow broadcasts on this export's channel when it picks
  // the job up and when the run settles.
  const {
    data: status,
    error: statusError,
    refetch: refetchStatus,
    isFetching: isFetchingStatus,
  } = trpc.decision.getExportStatus.useQuery(
    { exportId: exportId ?? '' },
    {
      enabled: Boolean(exportId) && !hasTimedOut,
      // Retries are off globally. Absorb a dropped request before the run
      // reports itself unreadable.
      retry: 2,
    },
  );

  const isResolved = status?.status === 'completed';
  const isFailed = status?.status === 'failed';
  // A completed record keeps its signed URL through a failed refetch;
  // `retryDownload` reports that failure.
  const unreadableError = exportId !== null && !isResolved ? statusError : null;
  const isRunning =
    exportId !== null &&
    !isResolved &&
    !isFailed &&
    !hasTimedOut &&
    !unreadableError;

  useEffect(() => {
    if (!unreadableError) {
      return;
    }
    logger.error('Could not read proposals export status', {
      error: unreadableError,
    });
    toast.error(t('decisions.proposals.exportStatusError'));
  }, [unreadableError, t]);

  useEffect(() => {
    if (!isFailed) {
      return;
    }
    const message =
      status && 'errorMessage' in status ? status.errorMessage : undefined;
    logger.error('Proposals export failed', { error: message });
    toast.error(message || t('decisions.proposals.exportFailed'));
    setExportId(null);
  }, [isFailed, status, t]);

  // Bounds silence, not duration: the timer restarts whenever the run reports a
  // new state, so a healthy large run is not aborted.
  const reportedState = status?.status;

  useEffect(() => {
    if (!isRunning) {
      return;
    }
    const timer = setTimeout(() => {
      setHasTimedOut(true);
      toast.error(t('decisions.proposals.exportTimeout'));
      setExportId(null);
    }, EXPORT_WAIT_TIMEOUT_MS);

    return () => clearTimeout(timer);
  }, [isRunning, reportedState, t]);

  const retryDownload = async () => {
    const { data, error } = await refetchStatus();
    const outcome = resolveExportRetryOutcome({
      errored: Boolean(error),
      status: data?.status,
      signedUrl: data && 'signedUrl' in data ? data.signedUrl : undefined,
    });

    if (outcome === 'recovered' || outcome === 'failure-already-reported') {
      return;
    }

    toast.error(t('decisions.proposals.exportPrepareError'));

    if (outcome === 'record-gone') {
      setExportId(null);
    }
  };

  if (unreadableError) {
    return { status: 'unreadable', retry: () => setExportId(null) };
  }

  if (isResolved) {
    // An older record has `truncated` without its counts; say nothing then.
    const { truncated, rowCount, total } = status;
    const truncation =
      truncated && rowCount != null && total != null
        ? { rowCount, total }
        : undefined;

    return {
      status: 'completed',
      signedUrl: status.signedUrl,
      fileName: status.fileName,
      truncation,
      isRetrying: isFetchingStatus,
      retryDownload,
      markTaken: () => setExportId(null),
    };
  }

  if (isRunning) {
    return {
      status: 'running',
      isStarting: startExport.isPending,
      progress: reportedState === 'processing' ? 'processing' : 'pending',
    };
  }

  return {
    status: 'idle',
    isStarting: startExport.isPending,
    start: (input) =>
      startExport.mutate({ processInstanceId, format: 'csv', ...input }),
  };
}
