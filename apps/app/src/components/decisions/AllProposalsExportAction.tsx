'use client';

import { trpc } from '@op/api/client';
import { PAGE_LIMIT, nextCursor } from '@op/common/client';

import { useTranslations } from '@/lib/i18n';

import { ProposalIdsExportDialog } from './ProposalIdsExportDialog';
import { useAllPages } from './useAllPages';

interface AllProposalsExportActionProps {
  processInstanceId: string;
  /** The phase whose template lists the fields. */
  phaseId: string;
}

export const AllProposalsExportAction = ({
  processInstanceId,
  phaseId,
}: AllProposalsExportActionProps) => {
  const t = useTranslations();
  const proposalIds = useAllProposalIds({ processInstanceId });

  return (
    <ProposalIdsExportDialog
      processInstanceId={processInstanceId}
      phaseId={phaseId}
      proposalIds={proposalIds}
      description={t('decisions.proposals.exportAllProposalsDescription', {
        count: proposalIds?.length ?? 0,
      })}
    />
  );
};

/** The "All proposals" tab's set with no filter, read across all pages. Undefined until the last page loads. */
function useAllProposalIds({
  processInstanceId,
}: {
  processInstanceId: string;
}): string[] | undefined {
  // The export's own phase scope holds only what reached the results phase, so
  // the ids are sent explicitly.
  const pages = useAllPages(
    trpc.decision.listAllProposals.useInfiniteQuery(
      { processInstanceId, limit: PAGE_LIMIT.max },
      { getNextPageParam: nextCursor },
    ),
  );

  return pages?.flatMap((page) => page.items.map(({ id }) => id));
}
