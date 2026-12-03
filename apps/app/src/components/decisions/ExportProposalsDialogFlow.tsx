'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { Button } from '@op/sense/Button';
import { type ReactNode, Suspense, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import {
  ExportProposalsDialog,
  ExportProposalsStepError,
  ExportProposalsStepSkeleton,
} from './ExportProposalsDialog';
import { ExportProposalsFieldsStep } from './ExportProposalsFieldsStep';
import { ExportProposalsRunAction } from './ExportProposalsRunAction';
import {
  type ListedProposalExportField,
  getListedProposalExportFields,
} from './proposalExportFields';
import {
  type ExportProposalsRunInput,
  type ExportProposalsRunState,
  useExportProposalsRun,
} from './useExportProposalsRun';

interface ExportProposalsDialogFlowProps {
  processInstanceId: string;
  /** The phase whose template lists the fields. Omit for the current phase. */
  phaseId?: string;
  /** Translated label of the control that opens the dialog. */
  triggerLabel: string;
  /** Keeps the trigger disabled. Omit to allow opening. */
  isTriggerDisabled?: boolean;
  /** What the run starts with. A change drops a settled run. */
  input: ExportProposalsRunInput;
  chosenFieldKeys: ReadonlySet<string>;
  onChosenFieldKeysChange: (chosenFieldKeys: ReadonlySet<string>) => void;
  /** The options step leads to the "Choose fields" step instead of starting the run. */
  isChoosingFields: boolean;
  /** Renders the options step with the footer's primary control. */
  children: (step: OptionsStepRenderProps) => ReactNode;
}

interface OptionsStepRenderProps {
  run: ExportProposalsRunState;
  primaryAction: ReactNode;
  /** The fields the "Choose fields" step lists. */
  fields: ListedProposalExportField[];
}

type ExportDialogStep = 'options' | 'fields';

export const ExportProposalsDialogFlow = ({
  processInstanceId,
  phaseId,
  triggerLabel,
  isTriggerDisabled,
  input,
  chosenFieldKeys,
  onChosenFieldKeysChange,
  isChoosingFields,
  children,
}: ExportProposalsDialogFlowProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [step, setStep] = useState<ExportDialogStep>('options');
  const run = useExportProposalsRun({ processInstanceId, input });

  const handleDialogOpenChange = (open: boolean) => {
    // Reset on open, not on close, so the closing dialog does not change step.
    if (open) {
      setStep('options');
    }
    setIsOpen(open);
  };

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
          <ExportProposalsDialogStepSuspense
            processInstanceId={processInstanceId}
            phaseId={phaseId}
            run={run}
            step={step}
            onStepChange={setStep}
            chosenFieldKeys={chosenFieldKeys}
            onChosenFieldKeysChange={onChosenFieldKeysChange}
            isChoosingFields={isChoosingFields}
            renderOptionsStep={children}
          />
        </Suspense>
      </APIErrorBoundary>
    </ExportProposalsDialog>
  );
};

const ExportProposalsDialogStepSuspense = ({
  processInstanceId,
  phaseId,
  run,
  step,
  onStepChange,
  chosenFieldKeys,
  onChosenFieldKeysChange,
  isChoosingFields,
  renderOptionsStep,
}: {
  processInstanceId: string;
  phaseId?: string;
  run: ExportProposalsRunState;
  step: ExportDialogStep;
  onStepChange: (step: ExportDialogStep) => void;
  chosenFieldKeys: ReadonlySet<string>;
  onChosenFieldKeysChange: (chosenFieldKeys: ReadonlySet<string>) => void;
  isChoosingFields: boolean;
  renderOptionsStep: (step: OptionsStepRenderProps) => ReactNode;
}) => {
  const t = useTranslations();
  const [{ proposalTemplate }] =
    trpc.decision.getPhaseProposalTemplate.useSuspenseQuery({
      processInstanceId,
      phaseId,
    });
  const fields = getListedProposalExportFields(proposalTemplate);

  const runAction = <ExportProposalsRunAction run={run} label={t('Export')} />;
  // A run under way or finished keeps its action, so its progress and its file
  // stay in sight.
  const isRunIdle = run.status === 'idle' && !run.isStarting;

  if (step === 'fields') {
    return (
      <ExportProposalsFieldsStep
        run={run}
        fields={fields}
        chosenKeys={chosenFieldKeys}
        onChosenKeysChange={onChosenFieldKeysChange}
        onBack={() => onStepChange('options')}
        primaryAction={runAction}
      />
    );
  }

  return renderOptionsStep({
    run,
    fields,
    primaryAction:
      isChoosingFields && isRunIdle ? (
        <Button onClick={() => onStepChange('fields')}>{t('Next')}</Button>
      ) : (
        runAction
      ),
  });
};
