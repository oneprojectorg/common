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
  phaseId: string;
  /** The phase's proposals, unfiltered: the export ignores the list's filters. */
  proposalCount: number;
  /** The list's category filter, or `ALL_CATEGORIES`. */
  categoryId: string;
}

export const PhaseProposalsExportAction = ({
  processInstanceId,
  phaseId,
  proposalCount,
  categoryId,
}: PhaseProposalsExportActionProps) => {
  const t = useTranslations();
  const [selection, setSelection] = useState(DEFAULT_PHASE_EXPORT_SELECTION);
  const isEmpty = useIsPhaseExportEmpty({
    processInstanceId,
    isListEmpty: proposalCount === 0,
  });
  const run = useExportProposalsRun({
    processInstanceId,
    input: getPhaseExportInput({ selection }),
  });

  return (
    <ExportProposalsDialogFlow
      processInstanceId={processInstanceId}
      phaseId={phaseId}
      isTriggerDisabled={isEmpty}
      run={run}
      description={t('decisions.proposals.exportPhaseDescription')}
      proposalCount={proposalCount}
      initialCategoryId={categoryId}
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
