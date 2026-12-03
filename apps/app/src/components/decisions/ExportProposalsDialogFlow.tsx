'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { Button } from '@op/sense/Button';
import { type ReactNode, Suspense, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import {
  ExportProposalsDialog,
  ExportProposalsOptionsStep,
  ExportProposalsStepError,
  ExportProposalsStepSkeleton,
} from './ExportProposalsDialog';
import { ExportProposalsFieldsStepSuspense } from './ExportProposalsFieldsStepSuspense';
import { ExportProposalsRunAction } from './ExportProposalsRunAction';
import type { ExportProposalsRunState } from './useExportProposalsRun';

interface ExportProposalsDialogFlowProps {
  processInstanceId: string;
  /** The phase whose template lists the fields. Omit for the current phase. */
  phaseId?: string;
  triggerLabel: string;
  /** Keeps the trigger disabled. Omit to allow opening. */
  isTriggerDisabled?: boolean;
  /** Held by the caller, so the run survives a close of the dialog. */
  run: ExportProposalsRunState;
  /** Translated line under the title that says what the file holds. */
  description: string;
  /** Proposals in this phase. Omit while unknown for no count. */
  proposalCount?: number;
  chosenFieldKeys: ReadonlySet<string>;
  onChosenFieldKeysChange: (chosenFieldKeys: ReadonlySet<string>) => void;
  /** The options step leads to the "Choose fields" step instead of starting the run. */
  isChoosingFields: boolean;
  /** The options step's own controls. They render inside the dialog's suspense boundary. */
  children: ReactNode;
}

type ExportDialogStep = 'options' | 'fields';

export const ExportProposalsDialogFlow = ({
  processInstanceId,
  phaseId,
  triggerLabel,
  isTriggerDisabled,
  run,
  description,
  proposalCount,
  chosenFieldKeys,
  onChosenFieldKeysChange,
  isChoosingFields,
  children,
}: ExportProposalsDialogFlowProps) => {
  const t = useTranslations();
  const [isOpen, setIsOpen] = useState(false);
  const [step, setStep] = useState<ExportDialogStep>('options');

  const handleDialogOpenChange = (open: boolean) => {
    // Reset on open, not on close, so the closing dialog does not change step.
    if (open) {
      setStep('options');
    }
    setIsOpen(open);
  };

  const runAction = <ExportProposalsRunAction run={run} label={t('Export')} />;
  // A run under way or finished keeps its action, so its progress and its file
  // stay in sight.
  const isRunIdle = run.status === 'idle' && !run.isStarting;

  return (
    <ExportProposalsDialog
      open={isOpen}
      onOpenChange={handleDialogOpenChange}
      triggerLabel={triggerLabel}
      isTriggerDisabled={isTriggerDisabled}
    >
      <APIErrorBoundary
        fallbacks={{ default: () => <ExportProposalsStepError /> }}
      >
        <Suspense fallback={<ExportProposalsStepSkeleton />}>
          {step === 'fields' ? (
            <ExportProposalsFieldsStepSuspense
              processInstanceId={processInstanceId}
              phaseId={phaseId}
              run={run}
              chosenKeys={chosenFieldKeys}
              onChosenKeysChange={onChosenFieldKeysChange}
              onBack={() => setStep('options')}
              primaryAction={runAction}
            />
          ) : (
            <ExportProposalsOptionsStep
              run={run}
              description={description}
              proposalCount={proposalCount}
              primaryAction={
                isChoosingFields && isRunIdle ? (
                  <Button onClick={() => setStep('fields')}>{t('Next')}</Button>
                ) : (
                  runAction
                )
              }
            >
              {children}
            </ExportProposalsOptionsStep>
          )}
        </Suspense>
      </APIErrorBoundary>
    </ExportProposalsDialog>
  );
};
