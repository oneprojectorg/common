'use client';

import { Button } from '@op/sense/Button';
import { type ReactNode, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ExportProposalsDialog } from './ExportProposalsDialog';
import { ExportProposalsFieldsStep } from './ExportProposalsFieldsStep';
import { ExportProposalsRunAction } from './ExportProposalsRunAction';
import type { ListedProposalExportField } from './proposalExportFields';
import {
  type ExportProposalsRunInput,
  type ExportProposalsRunState,
  useExportProposalsRun,
} from './useExportProposalsRun';

interface ExportProposalsDialogFlowProps {
  processInstanceId: string;
  /** Translated label of the control that opens the dialog. */
  triggerLabel: string;
  /** Keeps the trigger disabled. Omit to allow opening. */
  isTriggerDisabled?: boolean;
  /** What the run starts with. A change drops a settled run. */
  input: ExportProposalsRunInput;
  /** The fields the "Choose fields" step lists. */
  fields: ListedProposalExportField[];
  chosenFieldKeys: ReadonlySet<string>;
  onChosenFieldKeysChange: (chosenFieldKeys: ReadonlySet<string>) => void;
  /** The options step leads to the "Choose fields" step instead of starting the run. */
  isChoosingFields: boolean;
  /** Renders the options step with the footer's primary control. */
  children: (step: {
    run: ExportProposalsRunState;
    primaryAction: ReactNode;
  }) => ReactNode;
}

type ExportDialogStep = 'options' | 'fields';

export const ExportProposalsDialogFlow = ({
  processInstanceId,
  triggerLabel,
  isTriggerDisabled,
  input,
  fields,
  chosenFieldKeys,
  onChosenFieldKeysChange,
  isChoosingFields,
  children,
}: ExportProposalsDialogFlowProps) => {
  const t = useTranslations();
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
      {step === 'fields' ? (
        <ExportProposalsFieldsStep
          run={run}
          fields={fields}
          chosenKeys={chosenFieldKeys}
          onChosenKeysChange={onChosenFieldKeysChange}
          onBack={() => setStep('options')}
          primaryAction={runAction}
        />
      ) : (
        children({
          run,
          primaryAction:
            isChoosingFields && isRunIdle ? (
              <Button onClick={() => setStep('fields')}>{t('Next')}</Button>
            ) : (
              runAction
            ),
        })
      )}
    </ExportProposalsDialog>
  );
};
