'use client';

import { useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ExportProposalDetailsFieldSuspense } from './ExportProposalDetailsFieldSuspense';
import { ExportProposalsDialogFlow } from './ExportProposalsDialogFlow';
import { DEFAULT_PHASE_EXPORT_SELECTION } from './phaseExportSelection';
import {
  canExportProposalIds,
  getProposalIdsExportInput,
} from './proposalIdsExportSelection';
import {
  isExportRunInProgress,
  useExportProposalsRun,
} from './useExportProposalsRun';

interface ProposalIdsExportDialogProps {
  processInstanceId: string;
  /** The phase whose template lists the fields. */
  phaseId: string;
  /** The proposals the file holds. Undefined while they load. */
  proposalIds?: string[];
  description: string;
}

/** The export dialog for a fixed list of proposals: no scope choice, no pick step. */
export const ProposalIdsExportDialog = ({
  processInstanceId,
  phaseId,
  proposalIds,
  description,
}: ProposalIdsExportDialogProps) => {
  const t = useTranslations();
  const [selection, setSelection] = useState(DEFAULT_PHASE_EXPORT_SELECTION);
  const run = useExportProposalsRun({
    processInstanceId,
    input: getProposalIdsExportInput({
      selection,
      proposalIds: proposalIds ?? [],
    }),
  });

  return (
    <ExportProposalsDialogFlow
      processInstanceId={processInstanceId}
      phaseId={phaseId}
      isTriggerDisabled={!canExportProposalIds(proposalIds)}
      run={run}
      description={description}
      proposalCount={proposalIds?.length}
      canChooseProposals={false}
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
