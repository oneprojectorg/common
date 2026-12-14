'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { trpc } from '@op/api/client';
import { PAGE_LIMIT, nextCursor } from '@op/common/client';

import { useTranslations } from '@/lib/i18n';

import { ProposalIdsExportDialog } from './ProposalIdsExportDialog';
import { useAllPages } from './useAllPages';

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
  const selectedProposalIds = useSelectedProposalIds({ processInstanceId });

  return (
    <ProposalIdsExportDialog
      processInstanceId={processInstanceId}
      phaseId={phaseId}
      proposalIds={selectedProposalIds}
      description={t('decisions.proposals.exportResultsDescription', {
        count: selectedProposalIds?.length ?? 0,
      })}
    />
  );
};

/** Every selected proposal of the latest result, read across all pages. Undefined until the last page loads. */
function useSelectedProposalIds({
  processInstanceId,
}: {
  processInstanceId: string;
}): string[] | undefined {
  // The results tab shows one page; the export needs the whole selection.
  const pages = useAllPages(
    trpc.decision.getInstanceResults.useInfiniteQuery(
      { instanceId: processInstanceId, limit: PAGE_LIMIT.max },
      { getNextPageParam: nextCursor },
    ),
  );

  return pages?.flatMap((page) => page.items.map(({ id }) => id));
}
