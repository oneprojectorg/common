'use client';

import { useId, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ExportIncludeField, ExportIncludeOption } from './ExportIncludeField';
import { ExportProposalDetailsFieldSuspense } from './ExportProposalDetailsFieldSuspense';
import { ExportProposalsDialogFlow } from './ExportProposalsDialogFlow';
import {
  DEFAULT_REVIEW_PHASE_EXPORT_SELECTION,
  getReviewPhaseExportInput,
} from './phaseExportSelection';
import {
  isExportRunInProgress,
  useExportProposalsRun,
} from './useExportProposalsRun';
import { useIsPhaseExportEmpty } from './useIsPhaseExportEmpty';

interface ReviewProposalsExportActionProps {
  processInstanceId: string;
  phaseId: string;
  /** The phase's proposals, unfiltered: the export ignores the list's filters. */
  proposalCount: number;
  /** The list's category filter, or `ALL_CATEGORIES`. */
  categoryId: string;
}

export const ReviewProposalsExportAction = ({
  processInstanceId,
  phaseId,
  proposalCount,
  categoryId,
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
  const run = useExportProposalsRun({
    processInstanceId,
    input: getReviewPhaseExportInput({ selection }),
  });
  const isRunInProgress = isExportRunInProgress(run);

  return (
    <ExportProposalsDialogFlow
      processInstanceId={processInstanceId}
      phaseId={phaseId}
      isTriggerDisabled={isEmpty}
      run={run}
      description={t('exportPhaseReviewsDescription')}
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
        hint={t('exportProposalFieldsHint')}
        disabled={isRunInProgress}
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
          disabled={isRunInProgress}
        />
      </ExportIncludeField>
    </ExportProposalsDialogFlow>
  );
};
