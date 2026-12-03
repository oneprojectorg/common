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
  input: ExportProposalsRunInput;
  label: string;
  isStartDisabled?: boolean;
  variant?: ButtonVariant;
}

// A link, not an automatic download: the file arrives in the background, and a
// save dialog at an arbitrary moment is easy to miss.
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

// Not a toast: the toast is gone when the admin opens the file.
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
      aria-live="polite"
    >
      <LuTriangleAlert aria-hidden />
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

  const runningLabel =
    run.status === 'running' && run.progress === 'processing'
      ? t('decisions.proposals.exportGenerating')
      : t('decisions.proposals.exportPreparing');

  return (
    <>
      {/* The disabled button loses focus, so its label change is announced here. */}
      <span role="status" aria-live="polite" className="sr-only">
        {isRunning ? runningLabel : ''}
      </span>
      <Button
        variant={variant}
        // Not `loading` while running: the spinner would hide the progress label.
        disabled={isDisabled || isRunning}
        loading={run.isStarting}
        aria-busy={isRunning}
        onClick={() => start?.(input)}
      >
        <LuArrowDownToLine aria-hidden />
        {isRunning ? runningLabel : label}
      </Button>
    </>
  );
};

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
