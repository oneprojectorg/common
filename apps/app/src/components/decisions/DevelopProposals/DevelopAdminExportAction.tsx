'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { trpc } from '@op/api/client';
import { ProposalStatus } from '@op/api/encoders';
import type { ProposalTemplateSchema } from '@op/common/client';
import { FieldGroup } from '@op/sense/Field';
import { useId, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ExportIncludeField, ExportIncludeOption } from '../ExportIncludeField';
import { ExportProposalDetailsField } from '../ExportProposalDetailsField';
import { ExportProposalsOptionsStep } from '../ExportProposalsDialog';
import { ExportProposalsDialogFlow } from '../ExportProposalsDialogFlow';
import { FilterBarActions } from '../FilterBar';
import { getListedProposalExportFields } from '../proposalExportFields';
import { isExportRunInProgress } from '../useExportProposalsRun';
import {
  DEFAULT_DEVELOP_EXPORT_SELECTION,
  type DevelopExportSelection,
  getDevelopExportInput,
} from './developExportSelection';

export function DevelopAdminExportAction({
  processInstanceId,
  phaseId,
  proposalTemplate,
}: {
  processInstanceId: string;
  phaseId: string | undefined;
  /** The template of the developed proposals. */
  proposalTemplate: ProposalTemplateSchema | null | undefined;
}) {
  const t = useTranslations();
  const exportEnabled = useFeatureFlag('export-feature') ?? false;
  const [selection, setSelection] = useState(DEFAULT_DEVELOP_EXPORT_SELECTION);
  // The same input as the header's unfiltered count, so both share one request.
  const { data: proposalsCount } = trpc.decision.listProposals.useQuery(
    {
      processInstanceId,
      phaseId,
      status: ProposalStatus.SUBMITTED,
      limit: 1,
    },
    { enabled: exportEnabled },
  );

  if (!exportEnabled) {
    return null;
  }

  const proposalFields = getListedProposalExportFields(proposalTemplate);

  return (
    <FilterBarActions>
      <ExportProposalsDialogFlow
        processInstanceId={processInstanceId}
        triggerLabel={t('Export')}
        input={getDevelopExportInput({ selection, proposalTemplate })}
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
            description={t('decisions.develop.exportDescription')}
            proposalCount={proposalsCount?.total}
            primaryAction={primaryAction}
          >
            <DevelopExportIncludeFields
              selection={selection}
              onSelectionChange={setSelection}
              disabled={isExportRunInProgress(run)}
            />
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
    </FilterBarActions>
  );
}

function DevelopExportIncludeFields({
  selection,
  onSelectionChange,
  disabled,
}: {
  selection: DevelopExportSelection;
  onSelectionChange: (selection: DevelopExportSelection) => void;
  disabled: boolean;
}) {
  const t = useTranslations('decisions');
  const id = useId();
  const sourcesId = `${id}-sources`;

  return (
    <ExportIncludeField>
      <ExportIncludeOption
        id={sourcesId}
        label={t('develop.exportSourcesLabel')}
        description={t('develop.exportSourcesDescription')}
        checked={selection.includeSources}
        disabled={disabled}
        // Reviews start unchecked each time the sources come back.
        onCheckedChange={(checked) =>
          onSelectionChange({
            ...selection,
            includeSources: checked,
            includeReviews: false,
          })
        }
      />
      {selection.includeSources ? (
        <FieldGroup
          role="group"
          aria-labelledby={`${sourcesId}-label`}
          className="ps-6"
        >
          <ExportIncludeOption
            id={`${id}-reviews`}
            label={t('proposals.exportReviewsLabel')}
            description={t('develop.exportReviewsDescription')}
            checked={selection.includeReviews}
            disabled={disabled}
            onCheckedChange={(checked) =>
              onSelectionChange({ ...selection, includeReviews: checked })
            }
          />
        </FieldGroup>
      ) : null}
    </ExportIncludeField>
  );
}
