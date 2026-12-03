'use client';

import type { ProposalTemplateSchema } from '@op/common/client';
import { useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ExportProposalDetailsField } from './ExportProposalDetailsField';
import { ExportProposalsOptionsStep } from './ExportProposalsDialog';
import { ExportProposalsDialogFlow } from './ExportProposalsDialogFlow';
import {
  DEFAULT_PHASE_EXPORT_SELECTION,
  getPhaseExportInput,
} from './phaseExportSelection';
import { getListedProposalExportFields } from './proposalExportFields';
import { isExportRunInProgress } from './useExportProposalsRun';
import { useIsPhaseExportEmpty } from './useIsPhaseExportEmpty';

interface PhaseProposalsExportActionProps {
  processInstanceId: string;
  proposalTemplate: ProposalTemplateSchema | null | undefined;
  /** The phase's proposals, unfiltered: the export ignores the list's filters. */
  proposalCount: number;
}

/**
 * The proposals list's export: a dialog where the admin chooses the proposal
 * fields the file carries for every proposal in the phase.
 */
export const PhaseProposalsExportAction = ({
  processInstanceId,
  proposalTemplate,
  proposalCount,
}: PhaseProposalsExportActionProps) => {
  const t = useTranslations();
  const [selection, setSelection] = useState(DEFAULT_PHASE_EXPORT_SELECTION);
  const isEmpty = useIsPhaseExportEmpty({
    processInstanceId,
    isListEmpty: proposalCount === 0,
  });
  const proposalFields = getListedProposalExportFields(proposalTemplate);

  return (
    <ExportProposalsDialogFlow
      processInstanceId={processInstanceId}
      // "Export all", not a bare "Export": beside an active filter, "Export"
      // would read as exporting that selection.
      triggerLabel={t('decisions.proposals.exportAllAction')}
      isTriggerDisabled={isEmpty}
      input={getPhaseExportInput({ selection, proposalTemplate })}
      fields={proposalFields}
      chosenFieldKeys={selection.chosenProposalFieldKeys}
      onChosenFieldKeysChange={(chosenProposalFieldKeys) =>
        setSelection({ ...selection, chosenProposalFieldKeys })
      }
      isChoosingFields={selection.proposalFieldsChoice === 'chosen'}
    >
      {({ run, primaryAction }) => (
        <ExportProposalsOptionsStep
          run={run}
          description={t('decisions.proposals.exportPhaseDescription')}
          proposalCount={proposalCount}
          primaryAction={primaryAction}
        >
          <ExportProposalDetailsField
            value={selection.proposalFieldsChoice}
            onValueChange={(proposalFieldsChoice) =>
              setSelection({ ...selection, proposalFieldsChoice })
            }
            fields={proposalFields}
            chosenKeys={selection.chosenProposalFieldKeys}
            hint={t('decisions.proposals.exportProposalFieldsHint')}
            disabled={isExportRunInProgress(run)}
          />
        </ExportProposalsOptionsStep>
      )}
    </ExportProposalsDialogFlow>
  );
};
