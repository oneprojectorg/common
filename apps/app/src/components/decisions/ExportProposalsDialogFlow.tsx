'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { Button } from '@op/sense/Button';
import { type ReactNode, Suspense } from 'react';

import { useTranslations } from '@/lib/i18n';

import {
  ExportProposalsDialog,
  ExportProposalsOptionsStep,
  ExportProposalsStepError,
  ExportProposalsStepSkeleton,
} from './ExportProposalsDialog';
import { ExportProposalsFieldsStepSuspense } from './ExportProposalsFieldsStepSuspense';
import { ExportProposalsPickStepSuspense } from './ExportProposalsPickStepSuspense';
import { ExportProposalsReviewStepSuspense } from './ExportProposalsReviewStepSuspense';
import { ExportProposalsRunAction } from './ExportProposalsRunAction';
import type { ProposalExportScope } from './proposals/proposalExportScope';
import { useExportProposalsDialogSteps } from './useExportProposalsDialogSteps';
import {
  type ExportProposalsRunState,
  isExportRunInProgress,
} from './useExportProposalsRun';

interface ExportProposalsDialogFlowProps {
  processInstanceId: string;
  /** The phase whose template lists the fields. */
  phaseId: string;
  isTriggerDisabled?: boolean;
  /** Held by the caller, so the run survives a close of the dialog. */
  run: ExportProposalsRunState;
  description: string;
  /** Proposals in this phase. Omit while unknown for no count. */
  proposalCount?: number;
  /** Offers the choice between all proposals and picked ones. Omit to offer it. */
  canChooseProposals?: boolean;
  proposalScope: ProposalExportScope;
  onProposalScopeChange: (proposalScope: ProposalExportScope) => void;
  chosenFieldKeys: ReadonlySet<string>;
  onChosenFieldKeysChange: (chosenFieldKeys: ReadonlySet<string>) => void;
  /** The options step leads to the "Choose fields" step instead of starting the run. */
  isChoosingFields: boolean;
  /** Translated names of the extras the file carries. Omit when the dialog offers none. */
  includedExtraLabels?: readonly string[];
  /** The options step's controls. They may suspend. */
  children: ReactNode;
}

export const ExportProposalsDialogFlow = ({
  processInstanceId,
  phaseId,
  isTriggerDisabled,
  run,
  description,
  proposalCount,
  canChooseProposals = true,
  proposalScope: offeredProposalScope,
  onProposalScopeChange,
  chosenFieldKeys,
  onChosenFieldKeysChange,
  isChoosingFields,
  includedExtraLabels,
  children,
}: ExportProposalsDialogFlowProps) => {
  const t = useTranslations();
  // Without the choice the dialog never reaches the pick step.
  const proposalScope: ProposalExportScope = canChooseProposals
    ? offeredProposalScope
    : { ...offeredProposalScope, choice: 'all' };
  const steps = useExportProposalsDialogSteps({
    isChoosingFields,
    proposalScope,
    onProposalScopeChange,
    run,
  });

  const primaryAction =
    steps.primaryAction.kind === 'next' ? (
      <Button onClick={steps.goNext}>{t('Next')}</Button>
    ) : (
      <ExportProposalsRunAction
        run={steps.primaryAction.run}
        label={steps.primaryAction.label}
      />
    );

  return (
    <ExportProposalsDialog
      open={steps.isOpen}
      onOpenChange={steps.handleOpenChange}
      triggerLabel={t('Export')}
      isTriggerDisabled={isTriggerDisabled}
      size={steps.step === 'pick' ? 'wide' : 'default'}
    >
      <APIErrorBoundary
        fallbacks={{ default: () => <ExportProposalsStepError /> }}
      >
        <Suspense fallback={<ExportProposalsStepSkeleton />}>
          {steps.step === 'options' ? (
            <ExportProposalsOptionsStep
              run={run}
              description={description}
              proposalCount={proposalCount}
              canChooseProposals={canChooseProposals}
              proposalScope={proposalScope}
              onProposalScopeChoiceChange={steps.handleScopeChoiceChange}
              primaryAction={primaryAction}
            >
              {children}
            </ExportProposalsOptionsStep>
          ) : null}
          {steps.step === 'fields' ? (
            <ExportProposalsFieldsStepSuspense
              processInstanceId={processInstanceId}
              phaseId={phaseId}
              run={run}
              chosenKeys={chosenFieldKeys}
              onChosenKeysChange={onChosenFieldKeysChange}
              onBack={steps.goBack}
              primaryAction={primaryAction}
            />
          ) : null}
          {steps.step === 'pick' && proposalCount != null ? (
            <ExportProposalsPickStepSuspense
              processInstanceId={processInstanceId}
              proposalCount={proposalCount}
              pickedIds={proposalScope.pickedIds}
              onPickedIdsChange={steps.handlePickedIdsChange}
              disabled={isExportRunInProgress(run)}
              hasPickError={steps.hasPickError}
              onFilterChange={steps.clearPickError}
              onBack={steps.goBack}
              primaryAction={primaryAction}
            />
          ) : null}
          {steps.step === 'pick' && proposalCount == null ? (
            <ExportProposalsStepSkeleton />
          ) : null}
          {steps.step === 'review' ? (
            <ExportProposalsReviewStepSuspense
              processInstanceId={processInstanceId}
              phaseId={phaseId}
              run={run}
              proposalCount={proposalCount}
              proposalScope={proposalScope}
              isChoosingFields={isChoosingFields}
              chosenFieldKeys={chosenFieldKeys}
              includedExtraLabels={includedExtraLabels}
              onBack={steps.goBack}
              primaryAction={primaryAction}
            />
          ) : null}
        </Suspense>
      </APIErrorBoundary>
    </ExportProposalsDialog>
  );
};
