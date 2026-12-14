'use client';

import { useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ExportProposalDetailsFieldSuspense } from './ExportProposalDetailsFieldSuspense';
import { ExportProposalsDialogFlow } from './ExportProposalsDialogFlow';
import {
  DEFAULT_PHASE_EXPORT_SELECTION,
  getPhaseExportInput,
} from './phaseExportSelection';
import {
  isExportRunInProgress,
  useExportProposalsRun,
} from './useExportProposalsRun';
import { useIsPhaseExportEmpty } from './useIsPhaseExportEmpty';

interface PhaseProposalsExportActionProps {
  processInstanceId: string;
  /** The phase whose template lists the fields, and the phase exported unless `exportScope` is `process`. */
  phaseId: string;
  /** The exported proposals, unfiltered: the export ignores the list's filters. */
  proposalCount: number;
  /** `process`: every proposal of the "All proposals" tab, with no choice of proposals. Omit for the phase. */
  exportScope?: 'phase' | 'process';
}

export const PhaseProposalsExportAction = ({
  processInstanceId,
  phaseId,
  proposalCount,
  exportScope = 'phase',
}: PhaseProposalsExportActionProps) => {
  const t = useTranslations();
  const [selection, setSelection] = useState(DEFAULT_PHASE_EXPORT_SELECTION);
  const isProcessExport = exportScope === 'process';
  // The process set leaves rejected proposals out, so its count alone decides.
  const isPhaseEmpty = useIsPhaseExportEmpty({
    processInstanceId,
    phaseId,
    isListEmpty: !isProcessExport && proposalCount === 0,
  });
  const phaseInput = getPhaseExportInput({ selection, phaseId });
  const run = useExportProposalsRun({
    processInstanceId,
    input: isProcessExport
      ? { ...phaseInput, scope: { type: 'process' } }
      : phaseInput,
  });

  let isEmpty = isPhaseEmpty;
  let description = t('decisions.proposals.exportPhaseDescription');
  if (isProcessExport) {
    isEmpty = proposalCount === 0;
    description = t('decisions.proposals.exportAllProposalsDescription', {
      count: proposalCount,
    });
  }

  return (
    <ExportProposalsDialogFlow
      processInstanceId={processInstanceId}
      phaseId={phaseId}
      isTriggerDisabled={isEmpty}
      run={run}
      description={description}
      proposalCount={proposalCount}
      canChooseProposals={!isProcessExport}
      proposalScope={selection.proposalScope}
      onProposalScopeChange={(proposalScope) =>
        setSelection({ ...selection, proposalScope })
      }
      chosenFieldKeys={selection.chosenProposalFieldKeys}
      onChosenFieldKeysChange={(chosenProposalFieldKeys) =>
        setSelection({ ...selection, chosenProposalFieldKeys })
      }
      isChoosingFields={selection.proposalFieldsChoice === 'chosen'}
    >
      <ExportProposalDetailsFieldSuspense
        processInstanceId={processInstanceId}
        phaseId={phaseId}
        value={selection.proposalFieldsChoice}
        onValueChange={(proposalFieldsChoice) =>
          setSelection({ ...selection, proposalFieldsChoice })
        }
        chosenKeys={selection.chosenProposalFieldKeys}
        hint={t('decisions.proposals.exportProposalFieldsHint')}
        disabled={isExportRunInProgress(run)}
      />
    </ExportProposalsDialogFlow>
  );
};
