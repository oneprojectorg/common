'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { trpc } from '@op/api/client';
import { PAGE_LIMIT, nextCursor } from '@op/common/client';
import { useEffect, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ExportProposalDetailsFieldSuspense } from './ExportProposalDetailsFieldSuspense';
import { ExportProposalsDialogFlow } from './ExportProposalsDialogFlow';
import { DEFAULT_PHASE_EXPORT_SELECTION } from './phaseExportSelection';
import { getResultsExportInput } from './resultsExportSelection';
import {
  isExportRunInProgress,
  useExportProposalsRun,
} from './useExportProposalsRun';

interface ResultsExportActionProps {
  processInstanceId: string;
  /** The phase whose template lists the fields. */
  phaseId: string;
}

export const ResultsExportAction = (props: ResultsExportActionProps) => {
  const exportEnabled = useFeatureFlag('export-feature') ?? false;

  if (!exportEnabled) {
    return null;
  }

  return <ResultsExportDialog {...props} />;
};

const ResultsExportDialog = ({
  processInstanceId,
  phaseId,
}: ResultsExportActionProps) => {
  const t = useTranslations();
  const [selection, setSelection] = useState(DEFAULT_PHASE_EXPORT_SELECTION);
  const selectedProposalIds = useSelectedProposalIds({ processInstanceId });
  const run = useExportProposalsRun({
    processInstanceId,
    input: getResultsExportInput({
      selection,
      selectedProposalIds: selectedProposalIds ?? [],
    }),
  });

  return (
    <ExportProposalsDialogFlow
      processInstanceId={processInstanceId}
      phaseId={phaseId}
      isTriggerDisabled={!selectedProposalIds?.length}
      run={run}
      description={t('decisions.proposals.exportResultsDescription', {
        count: selectedProposalIds?.length ?? 0,
      })}
      proposalCount={selectedProposalIds?.length}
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

/** Every selected proposal of the latest result, read across all pages. Undefined until the last page loads. */
function useSelectedProposalIds({
  processInstanceId,
}: {
  processInstanceId: string;
}): string[] | undefined {
  const { data, hasNextPage, isFetchingNextPage, fetchNextPage } =
    trpc.decision.getInstanceResults.useInfiniteQuery(
      { instanceId: processInstanceId, limit: PAGE_LIMIT.max },
      { getNextPageParam: nextCursor },
    );

  // The results tab shows one page; the export needs the whole selection.
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage) {
      fetchNextPage();
    }
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  if (!data || hasNextPage) {
    return undefined;
  }
  return data.pages.flatMap((page) => page.items.map(({ id }) => id));
}
