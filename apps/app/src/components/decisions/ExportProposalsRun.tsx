'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { type RouterInput, trpc } from '@op/api/client';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';
import { type ReactNode, useEffect, useState } from 'react';
import type { FallbackProps } from 'react-error-boundary';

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
      /** Last state the run reported. A record not read yet counts as `pending`. */
      progress: 'pending' | 'processing';
    }
  | {
      status: 'completed';
      /** Absent when signing failed. `retryDownload` re-reads the record. */
      signedUrl?: string;
      fileName?: string;
      /** Set when the file holds fewer proposals than the phase. */
      truncation?: { rowCount: number; total: number };
      isRetrying: boolean;
      retryDownload: () => Promise<void>;
      /** Retires the run once its file is taken: one file per run. */
      markTaken: () => void;
    }
  | {
      /** The status query failed, so the run's outcome is unknown. */
      status: 'unreadable';
      /** Remounts the run at idle, which drops the run in flight. */
      retry: () => void;
    };

/**
 * Headless state of one admin CSV export of the current phase's non-draft
 * proposals: start, wait on the run's realtime channel, time out, and offer the
 * file. The run lives as long as this component stays mounted, so a surface
 * that shows it (a dialog) can close and reopen inside `children`.
 *
 * The error boundary is part of the component, so no consumer can leave the
 * status query's escalation uncaught; it reaches `children` as `unreadable`.
 */
export const ExportProposalsRun = ({
  processInstanceId,
  children,
}: {
  processInstanceId: string;
  children: (run: ExportProposalsRunState) => ReactNode;
}) => (
  <APIErrorBoundary
    fallbacks={{
      // One fallback for every status: `getExportStatus` also answers 403 for
      // an export id of another user, which is a bug rather than lost access.
      default: ({ error, resetErrorBoundary }: FallbackProps) => (
        <ExportStatusUnreadable error={error} onRetry={resetErrorBoundary}>
          {children}
        </ExportStatusUnreadable>
      ),
    }}
  >
    <ExportProposalsRunContent processInstanceId={processInstanceId}>
      {children}
    </ExportProposalsRunContent>
  </APIErrorBoundary>
);

/**
 * Not phrased as a failure: the workflow may still write the file, and the
 * client has only lost sight of it.
 */
const ExportStatusUnreadable = ({
  error,
  onRetry,
  children,
}: {
  error: unknown;
  onRetry: () => void;
  children: (run: ExportProposalsRunState) => ReactNode;
}) => {
  const t = useTranslations();

  // Announced by toast, the same way a reported failure is. A live region would
  // compete with it to describe the same event.
  useEffect(() => {
    logger.error('Could not read proposals export status', { error });
    toast.error(t('decisions.proposals.exportStatusError'));
  }, [error, t]);

  return children({ status: 'unreadable', retry: onRetry });
};

/**
 * `exportId` drives the run: setting it enables the status query, clearing it
 * returns to idle. Export state is cache-only, so that id is the only handle on
 * a finished run, and every path that clears it is deliberate.
 */
const ExportProposalsRunContent = ({
  processInstanceId,
  children,
}: {
  processInstanceId: string;
  children: (run: ExportProposalsRunState) => ReactNode;
}) => {
  const t = useTranslations();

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

  // No polling. The workflow broadcasts on this export's channel when it picks
  // the job up and again when the run settles, and the subscriber re-reads once
  // the channel is live. That covers an export reaching either of those before
  // the socket join lands.
  const {
    data: status,
    refetch: refetchStatus,
    isFetching: isFetchingStatus,
  } = trpc.decision.getExportStatus.useQuery(
    { exportId: exportId ?? '' },
    {
      enabled: Boolean(exportId) && !hasTimedOut,
      // Escalate to the boundary while the run is unresolved: a failed read
      // leaves `status` undefined, and the silence timer would then report a
      // timeout the client cannot claim. A completed record is exempt, because
      // its signed URL is the only route to the file.
      throwOnError: (_error, query) => query.state.data?.status !== 'completed',
      // Retries are off globally. Absorb a dropped request before escalating,
      // because the boundary reset drops `exportId` and the run with it.
      retry: 2,
    },
  );

  // `not_found` is not a member of ExportStatusData['status'], so matching a
  // terminal state narrows away the not-found branch on its own.
  const isResolved = status?.status === 'completed';
  const isFailed = status?.status === 'failed';
  const isRunning =
    exportId !== null && !isResolved && !isFailed && !hasTimedOut;

  // Surface a failed workflow once, then return to idle so the admin can retry.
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
  // new state. A total-time bound would abort a healthy large run.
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

  // `throwOnError` stops escalating once a record is `completed`, so a failed
  // retry lands here and must be reported, or the control looks like it did
  // nothing.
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

  if (isResolved) {
    // Both counts are written with `truncated`, so their absence means an older
    // record. Staying quiet beats "Only 0 of 0 proposals".
    const { truncated, rowCount, total } = status;
    const truncation =
      truncated && rowCount != null && total != null
        ? { rowCount, total }
        : undefined;

    return children({
      status: 'completed',
      signedUrl: status.signedUrl,
      fileName: status.fileName,
      truncation,
      isRetrying: isFetchingStatus,
      retryDownload,
      markTaken: () => setExportId(null),
    });
  }

  if (isRunning) {
    return children({
      status: 'running',
      isStarting: startExport.isPending,
      progress: reportedState === 'processing' ? 'processing' : 'pending',
    });
  }

  return children({
    status: 'idle',
    isStarting: startExport.isPending,
    start: (input) =>
      startExport.mutate({ processInstanceId, format: 'csv', ...input }),
  });
};
