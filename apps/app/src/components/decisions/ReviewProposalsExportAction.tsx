'use client';

import { useId, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ExportIncludeField, ExportIncludeOption } from './ExportIncludeField';
import { ExportProposalDetailsField } from './ExportProposalDetailsField';
import { ExportProposalsOptionsStep } from './ExportProposalsDialog';
import { ExportProposalsDialogFlow } from './ExportProposalsDialogFlow';
import {
  DEFAULT_REVIEW_PHASE_EXPORT_SELECTION,
  getReviewPhaseExportInput,
} from './phaseExportSelection';
import { isExportRunInProgress } from './useExportProposalsRun';
import { useIsPhaseExportEmpty } from './useIsPhaseExportEmpty';

interface ReviewProposalsExportActionProps {
  processInstanceId: string;
  /** The phase's proposals, unfiltered: the export ignores the list's filters. */
  proposalCount: number;
}

/**
 * The review list's export: a dialog where the admin chooses the proposal
 * fields and whether the file carries one row per completed review.
 */
export const ReviewProposalsExportAction = ({
  processInstanceId,
  proposalCount,
}: ReviewProposalsExportActionProps) => {
  const t = useTranslations('decisions.proposals');
  const reviewsId = useId();
  const [selection, setSelection] = useState(
    DEFAULT_REVIEW_PHASE_EXPORT_SELECTION,
  );
  const isEmpty = useIsPhaseExportEmpty({
    processInstanceId,
    isListEmpty: proposalCount === 0,
  });

  return (
    <ExportProposalsDialogFlow
      processInstanceId={processInstanceId}
      // "Export all", not a bare "Export": beside an active filter, "Export"
      // would read as exporting that selection.
      triggerLabel={t('exportAllAction')}
      isTriggerDisabled={isEmpty}
      input={getReviewPhaseExportInput({ selection })}
      chosenFieldKeys={selection.chosenProposalFieldKeys}
      onChosenFieldKeysChange={(chosenProposalFieldKeys) =>
        setSelection({ ...selection, chosenProposalFieldKeys })
      }
      isChoosingFields={selection.proposalFieldsChoice === 'chosen'}
    >
      {({ run, primaryAction, fields }) => (
        <ExportProposalsOptionsStep
          run={run}
          description={t('exportPhaseReviewsDescription')}
          proposalCount={proposalCount}
          primaryAction={primaryAction}
        >
          <ExportProposalDetailsField
            value={selection.proposalFieldsChoice}
            onValueChange={(proposalFieldsChoice) =>
              setSelection({ ...selection, proposalFieldsChoice })
            }
            fields={fields}
            chosenKeys={selection.chosenProposalFieldKeys}
            hint={t('exportProposalFieldsHint')}
            disabled={isExportRunInProgress(run)}
          />
          <ExportIncludeField>
            <ExportIncludeOption
              id={reviewsId}
              label={t('exportReviewsLabel')}
              description={t('exportReviewsDescription')}
              checked={selection.includeReviews}
              onCheckedChange={(includeReviews) =>
                setSelection({ ...selection, includeReviews })
              }
              disabled={isExportRunInProgress(run)}
            />
          </ExportIncludeField>
        </ExportProposalsOptionsStep>
      )}
    </ExportProposalsDialogFlow>
  );
};
