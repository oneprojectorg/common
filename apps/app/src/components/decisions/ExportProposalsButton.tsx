'use client';

import { trpc } from '@op/api/client';
import { ProposalStatus } from '@op/api/encoders';
import type { ProposalExportReviewField } from '@op/common/client';
import { Button } from '@op/sense/Button';
import { LuArrowDownToLine, LuDownload, LuTriangleAlert } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ButtonLink } from '@/components/ButtonLink';

import {
  ExportProposalsRun,
  type ExportProposalsRunState,
} from './ExportProposalsRun';

export interface ExportProposalsButtonProps {
  processInstanceId: string;
  /**
   * Nothing to export. Not the filtered count: the export ignores the list's
   * filters, so a view narrowed to nothing still has rows to hand over.
   *
   * The phase's unfiltered count is the closest signal the list already holds.
   * It is near enough to enable a button, but not an exact preview. The caller's
   * own visibility counts it.
   */
  isListEmpty?: boolean;
  /** Rubric fields the file adds as review answer columns. Omit for every rubric field. */
  reviewFields?: ProposalExportReviewField[];
  /** Translated label of the idle button. Omit for "Export all". */
  label?: string;
}

/**
 * React component for the admin-only CSV export of every non-draft proposal in
 * the current phase, as one button that follows the run.
 *
 * It does not follow the list's filters, so two admins get the same file from
 * the same button. The file covers the current phase, not the instance's whole
 * history.
 *
 * The file is offered as an explicit link, not an automatic download, because
 * it arrives in the background and a save dialog at an arbitrary moment is easy
 * to miss.
 */
export const ExportProposalsButton = ({
  processInstanceId,
  isListEmpty,
  reviewFields,
  label,
}: ExportProposalsButtonProps) => (
  <ExportProposalsRun processInstanceId={processInstanceId}>
    {(run) =>
      run.status === 'unreadable' ? (
        <ExportStatusUnreadableButton onRetry={run.retry} />
      ) : (
        <ExportProposalsButtonContent
          run={run}
          processInstanceId={processInstanceId}
          isListEmpty={isListEmpty}
          reviewFields={reviewFields}
          label={label}
        />
      )
    }
  </ExportProposalsRun>
);

/**
 * React component for the settled state of an export: the download link, or a
 * retry control when the server could not sign a URL.
 *
 * {@link ExportProposalsButtonContent} renders this once the status query
 * reports `completed`, and `signedUrl` alone decides which of the two controls
 * appears. Both render behind one polite live region, because an export settles
 * without a navigation and settling swaps the control for a different element.
 *
 * The download is a `ButtonLink` rather than a button with a click handler, so
 * the browser owns the transfer and a screen reader announces a link. Taking it
 * calls `onTaken`, which retires the export id: one file per run.
 *
 * A completed export with no URL is a real state, not a defect. The run
 * succeeded and the object remains in the bucket, and only the signature is
 * missing, so the server reports a completed export without a URL instead of a
 * failure. Re-reading the record is the whole recovery, which is what `onRetry`
 * does. A fall through to the idle button would leave the admin with no download
 * and no stated reason.
 *
 * @param signedUrl - Signed download URL from the record. Absent when signing
 *   failed, which is what selects the retry control.
 * @param fileName - Name the browser saves the CSV under. These links are
 *   cross-origin, so this only names the file; `exportDownloadOptions` on the
 *   signed URL is what forces the save.
 * @param isRetrying - A re-read is in flight. Disables the retry control and
 *   swaps its label for "Preparing...".
 * @param onRetry - Re-reads the export record. Runs on a retry click.
 * @param onTaken - Retires the export id. Runs once the admin takes the
 *   download.
 */
const CompletedExportAction = ({
  signedUrl,
  fileName,
  isRetrying,
  onRetry,
  onTaken,
}: {
  signedUrl?: string;
  fileName?: string;
  isRetrying: boolean;
  onRetry: () => void | Promise<void>;
  onTaken: () => void;
}) => {
  const t = useTranslations();

  // The export settles without a navigation. Settling also swaps this control
  // for a different element, so a screen reader that follows the button gets no
  // reason to look again. This region announces both settled states, so the two
  // branches below do not each need one.
  const settledAnnouncement = signedUrl
    ? t('decisions.proposals.exportReady')
    : t('decisions.proposals.exportPrepareError');

  const announcement = (
    <span role="status" aria-live="polite" className="sr-only">
      {settledAnnouncement}
    </span>
  );

  if (!signedUrl) {
    return (
      <>
        {announcement}
        <Button
          variant="outline"
          onClick={() => {
            void onRetry();
          }}
          disabled={isRetrying}
          // The idle button below sets this for the same reason. A screen
          // reader reports `disabled` on its own as "unavailable", and a retry
          // in flight is not unavailable.
          aria-busy={isRetrying}
        >
          <LuDownload aria-hidden />
          {isRetrying
            ? t('decisions.proposals.exportPreparing')
            : t('decisions.proposals.exportRetryAction')}
        </Button>
      </>
    );
  }

  return (
    <>
      {announcement}
      {/* A link, not a button: the browser owns the download. `ButtonLink`
          carries the base-ui flags that keep it announced as a link. */}
      <ButtonLink
        variant="outline"
        // Cross-origin, so `download` only names the file.
        // `exportDownloadOptions` is what forces the save.
        href={signedUrl}
        download={fileName}
        target="_blank"
        rel="noopener noreferrer"
        onClick={onTaken}
      >
        <LuDownload aria-hidden />
        {t('admin.downloadCsvAction')}
      </ButtonLink>
    </>
  );
};

/**
 * React component for every state of the run except `unreadable`: the idle and
 * running button, or the settled download control.
 *
 * @param isListEmpty - The phase holds no proposals, so the button stays
 *   disabled. See {@link ExportProposalsButtonProps} for why this is not the
 *   filtered count.
 */
const ExportProposalsButtonContent = ({
  run,
  processInstanceId,
  isListEmpty = false,
  reviewFields,
  label,
}: ExportProposalsButtonProps & {
  run: Exclude<ExportProposalsRunState, { status: 'unreadable' }>;
}) => {
  const t = useTranslations();

  const { data: rejectedData, isError } = trpc.decision.listProposals.useQuery(
    { processInstanceId, status: ProposalStatus.REJECTED, limit: 1 },
    {
      enabled: isListEmpty,
      staleTime: 30 * 1000,
      refetchOnMount: 'always',
    },
  );
  const isEmpty =
    isListEmpty &&
    (rejectedData === undefined ? !isError : rejectedData.total === 0);

  if (run.status === 'completed') {
    const completedAction = (
      <CompletedExportAction
        signedUrl={run.signedUrl}
        fileName={run.fileName}
        isRetrying={run.isRetrying}
        onRetry={run.retryDownload}
        onTaken={run.markTaken}
      />
    );

    if (run.truncation) {
      return (
        <div className="flex flex-col items-start gap-1">
          {completedAction}
          <ExportTruncationNotice
            rowCount={run.truncation.rowCount}
            total={run.truncation.total}
          />
        </div>
      );
    }

    return completedAction;
  }

  const isRunning = run.status === 'running';
  const start = run.status === 'idle' ? run.start : undefined;

  // Accepted-but-not-started and running fail differently: a wait stuck on the
  // first means nothing picked the job up.
  const runningLabel =
    run.status === 'running' && run.progress === 'processing'
      ? t('decisions.proposals.exportGenerating')
      : t('decisions.proposals.exportPreparing');

  return (
    <>
      {/* Disabling the button takes focus with it, so the label moving from
          "Preparing..." to "Generating..." is announced from here. */}
      <span role="status" aria-live="polite" className="sr-only">
        {isRunning ? runningLabel : ''}
      </span>
      <Button
        variant="outline"
        // Disabled rather than `loading` once a run is under way: the spinner
        // would hide the label, which is the only thing that says which part is
        // busy.
        disabled={isEmpty || isRunning}
        loading={run.isStarting}
        // Disabled alone reads as "unavailable", which a run in progress is not.
        aria-busy={isRunning}
        onClick={() => start?.({ reviewFields })}
      >
        <LuArrowDownToLine aria-hidden />
        {/* The default names what the export covers: a bare "Export" beside an
          active filter would read as exporting that selection. A caller that
          passes its own label owns that meaning. */}
        {isRunning
          ? runningLabel
          : (label ?? t('decisions.proposals.exportAllAction'))}
      </Button>
    </>
  );
};

/**
 * React component for the control shown when the run's status cannot be read.
 * Retrying remounts the run at idle.
 */
const ExportStatusUnreadableButton = ({ onRetry }: { onRetry: () => void }) => {
  const t = useTranslations();

  return (
    <Button variant="outline" onClick={onRetry}>
      <LuTriangleAlert aria-hidden />
      {t('Try again')}
    </Button>
  );
};

/**
 * Warning line under a completed export's download control, naming how many of
 * the instance's proposals the file actually holds.
 *
 * A truncated export is the one case where the file cannot speak for itself: it
 * is well-formed, it reports success, and nothing in it marks where the rows
 * stop. Rendered beside the download rather than raised as a toast, because a
 * toast is gone by the time the admin opens the CSV and it is the person
 * holding the file who needs to know it is incomplete.
 *
 * @param rowCount - Proposals the file holds. The export's `EXPORT_MAX_ROWS`
 *   ceiling caps the read, so this stops there whenever the instance holds more.
 * @param total - Proposals the instance held when the read started. A complete
 *   file would carry this many.
 */
const ExportTruncationNotice = ({
  rowCount,
  total,
}: {
  rowCount: number;
  total: number;
}) => {
  const t = useTranslations();

  return (
    <p
      className="flex items-center gap-1 text-label text-warning-muted-foreground"
      // Appears when the run settles, with no navigation to announce it.
      aria-live="polite"
    >
      <LuTriangleAlert aria-hidden />
      {/* ICU `number` rather than bare interpolation: these run to five
          figures, and grouping separators are locale-specific. */}
      {t('decisions.proposals.exportPartialNotice', {
        rowCount,
        total,
      })}
    </p>
  );
};
