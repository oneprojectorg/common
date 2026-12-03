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
 * The one control that follows an export run. The file is a link, not an
 * automatic download: it arrives in the background, and a save dialog at an
 * arbitrary moment is easy to miss.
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
 * The file is well-formed and reports success, so only this line says it is
 * incomplete. Not a toast: the toast is gone when the admin opens the file.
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
 * A completed run without a URL means only the signing failed: the file is in
 * the bucket, so re-reading the record is the whole recovery.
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

  // Settling swaps the control for another element without a navigation.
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
          // Disabled alone reads as "unavailable", which a retry in flight is not.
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
