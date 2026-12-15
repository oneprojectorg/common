'use client';

import { useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import {
  DEFAULT_PROPOSAL_EXPORT_SCOPE,
  type ProposalExportScope,
  type ProposalExportScopeChoice,
} from './proposals/proposalExportScope';
import type { ExportProposalsRunState } from './useExportProposalsRun';

type ExportProposalsDialogStep = 'options' | 'fields' | 'pick' | 'review';

type ExportProposalsPrimaryAction =
  | { kind: 'next' }
  | { kind: 'run'; run: ExportProposalsRunState; label: string };

export function useExportProposalsDialogSteps({
  isChoosingFields,
  proposalScope,
  onProposalScopeChange,
  run,
}: {
  isChoosingFields: boolean;
  proposalScope: ProposalExportScope;
  onProposalScopeChange: (proposalScope: ProposalExportScope) => void;
  run: ExportProposalsRunState;
}) {
  const t = useTranslations();
  const [isOpen, setIsOpen] = useState(false);
  const [step, setStep] = useState<ExportProposalsDialogStep>('options');
  const [hasPickError, setHasPickError] = useState(false);

  const steps = getExportProposalsDialogSteps({
    isChoosingFields,
    scopeChoice: proposalScope.choice,
  });
  const nextStep = steps[steps.indexOf(step) + 1];
  const pickedCount = proposalScope.pickedIds.size;
  const isPickMissing =
    proposalScope.choice === 'selected' && pickedCount === 0;
  // A run under way or finished keeps its action, so its progress and its file
  // stay in sight.
  const isRunIdle = run.status === 'idle' && !run.isStarting;

  const handleOpenChange = (open: boolean) => {
    // Reset on open, not on close, so the closing dialog does not change step.
    if (open) {
      setStep('options');
      setHasPickError(false);
      // Picks and scope stay while a run holds them as its input.
      if (isRunIdle) {
        onProposalScopeChange(DEFAULT_PROPOSAL_EXPORT_SCOPE);
      }
    }
    setIsOpen(open);
  };

  const goNext = () => {
    if (isPickMissing && (step === 'pick' || step === 'review')) {
      setStep('pick');
      setHasPickError(true);
      return;
    }
    if (nextStep) {
      setStep(nextStep);
    }
  };

  const goBack = () => {
    setStep(steps[steps.indexOf(step) - 1] ?? 'options');
    setHasPickError(false);
  };

  const handleScopeChoiceChange = (choice: ProposalExportScopeChoice) => {
    onProposalScopeChange({ ...proposalScope, choice });
    setHasPickError(false);
  };

  const handlePickedIdsChange = (pickedIds: ReadonlySet<string>) => {
    onProposalScopeChange({ ...proposalScope, pickedIds });
    setHasPickError(false);
  };

  const getPrimaryAction = (): ExportProposalsPrimaryAction => {
    if (nextStep && isRunIdle) {
      return { kind: 'next' };
    }
    const label =
      proposalScope.choice === 'selected' && pickedCount > 0
        ? t('decisions.proposals.exportPickedAction', { count: pickedCount })
        : t('Export');
    if (run.status === 'idle' && isPickMissing) {
      return { kind: 'run', run: { ...run, start: goNext }, label };
    }
    return { kind: 'run', run, label };
  };

  return {
    isOpen,
    step,
    hasPickError,
    primaryAction: getPrimaryAction(),
    handleOpenChange,
    goNext,
    goBack,
    handleScopeChoiceChange,
    handlePickedIdsChange,
    clearPickError: () => setHasPickError(false),
  };
}

function getExportProposalsDialogSteps({
  isChoosingFields,
  scopeChoice,
}: {
  isChoosingFields: boolean;
  scopeChoice: ProposalExportScopeChoice;
}): ExportProposalsDialogStep[] {
  const steps: ExportProposalsDialogStep[] = ['options'];
  if (isChoosingFields) {
    steps.push('fields');
  }
  if (scopeChoice === 'selected') {
    steps.push('pick');
  }
  // Straight from Options nothing is hidden, so there is nothing to review.
  if (steps.length > 1) {
    steps.push('review');
  }
  return steps;
}
