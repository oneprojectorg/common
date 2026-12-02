'use client';

import { Button } from '@op/sense/Button';
import type { ComponentProps } from 'react';
import { LuArrowDownToLine, LuDownload, LuTriangleAlert } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ButtonLink } from '@/components/ButtonLink';

import type {
  ExportProposalsRunInput,
  ExportProposalsRunState,
} from './useExportProposalsRun';

type ButtonVariant = ComponentProps<typeof Button>['variant'];

interface ExportProposalsRunActionProps {
  run: ExportProposalsRunState;
  /** What a click on the idle action starts. */
  input: ExportProposalsRunInput;
  /** Translated label of the idle action. */
  label: string;
  /** Keeps the idle action disabled. Omit to allow a start. */
  isStartDisabled?: boolean;
  /** Omit for the primary button. */
  variant?: ButtonVariant;
}

/**
 * React component for the one control that follows an export run: start it,
 * show its progress, offer its file, or retry a run whose status is lost.
 *
 * The file is offered as an explicit link, not an automatic download, because
 * it arrives in the background and a save dialog at an arbitrary moment is easy
 * to miss.
 */
export const ExportProposalsRunAction = ({
  run,
  input,
  label,
  isStartDisabled = false,
  variant = 'default',
}: ExportProposalsRunActionProps) => {
  if (run.status === 'unreadable') {
    return (
      <ExportStatusUnreadableButton variant={variant} onRetry={run.retry} />
    );
  }

  if (run.status === 'completed') {
    return (
      <CompletedExportAction
        variant={variant}
        signedUrl={run.signedUrl}
        fileName={run.fileName}
        isRetrying={run.isRetrying}
        onRetry={run.retryDownload}
        onTaken={run.markTaken}
      />
    );
  }

  return (
    <StartExportButton
      run={run}
      input={input}
      label={label}
      isDisabled={isStartDisabled}
      variant={variant}
    />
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
export const ExportTruncationNotice = ({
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

/** React component for the idle and running states of the run. */
const StartExportButton = ({
  run,
  input,
  label,
  isDisabled,
  variant,
}: {
  run: Extract<ExportProposalsRunState, { status: 'idle' | 'running' }>;
  input: ExportProposalsRunInput;
  label: string;
  isDisabled: boolean;
  variant: ButtonVariant;
}) => {
  const t = useTranslations();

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
        variant={variant}
        // Disabled rather than `loading` once a run is under way: the spinner
        // would hide the label, which is the only thing that says which part is
        // busy.
        disabled={isDisabled || isRunning}
        loading={run.isStarting}
        // Disabled alone reads as "unavailable", which a run in progress is not.
        aria-busy={isRunning}
        onClick={() => start?.(input)}
      >
        <LuArrowDownToLine aria-hidden />
        {isRunning ? runningLabel : label}
      </Button>
    </>
  );
};

/**
 * React component for the settled state of an export: the download link, or a
 * retry control when the server could not sign a URL.
 *
 * Both render behind one polite live region, because an export settles without
 * a navigation and settling swaps the control for a different element.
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
  variant,
  signedUrl,
  fileName,
  isRetrying,
  onRetry,
  onTaken,
}: {
  variant: ButtonVariant;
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
          variant={variant}
          onClick={() => {
            void onRetry();
          }}
          disabled={isRetrying}
          // The start button sets this for the same reason. A screen reader
          // reports `disabled` on its own as "unavailable", and a retry in
          // flight is not unavailable.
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
        variant={variant}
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
 * React component for the control shown when the run's status cannot be read.
 * Retrying remounts the run at idle.
 */
const ExportStatusUnreadableButton = ({
  variant,
  onRetry,
}: {
  variant: ButtonVariant;
  onRetry: () => void;
}) => {
  const t = useTranslations();

  return (
    <Button variant={variant} onClick={onRetry}>
      <LuTriangleAlert aria-hidden />
      {t('Try again')}
    </Button>
  );
};
