'use client';

import { trpc } from '@op/api/client';
import { ProposalStatus } from '@op/api/encoders';

import { useTranslations } from '@/lib/i18n';

import {
  ExportProposalsRunAction,
  ExportTruncationNotice,
} from './ExportProposalsRunAction';
import { useExportProposalsRun } from './useExportProposalsRun';

interface ExportProposalsButtonProps {
  processInstanceId: string;
  /**
   * Nothing to export. Not the filtered count: the export ignores the list's
   * filters, so a view narrowed to nothing still has rows to hand over.
   *
   * The phase's unfiltered count is the closest signal the list already holds.
   * It is near enough to enable a button, but not an exact preview. The caller's
   * own visibility counts it.
   */
  isListEmpty?: boolean;
}

/**
 * React component for the admin-only CSV export of every non-draft proposal in
 * the current phase, as one button that follows the run.
 *
 * It does not follow the list's filters, so two admins get the same file from
 * the same button. The file covers the current phase, not the instance's whole
 * history.
 */
export const ExportProposalsButton = ({
  processInstanceId,
  isListEmpty = false,
}: ExportProposalsButtonProps) => {
  const t = useTranslations();
  const run = useExportProposalsRun({ processInstanceId });

  const { data: rejectedData, isError } = trpc.decision.listProposals.useQuery(
    { processInstanceId, status: ProposalStatus.REJECTED, limit: 1 },
    {
      enabled: isListEmpty,
      staleTime: 30 * 1000,
      refetchOnMount: 'always',
    },
  );
  const isEmpty =
    isListEmpty &&
    (rejectedData === undefined ? !isError : rejectedData.total === 0);

  // "Export all", not a bare "Export": beside an active filter, "Export" would
  // read as exporting that selection.
  const action = (
    <ExportProposalsRunAction
      run={run}
      input={{}}
      label={t('decisions.proposals.exportAllAction')}
      isStartDisabled={isEmpty}
      variant="outline"
    />
  );

  if (run.status === 'completed' && run.truncation) {
    return (
      <div className="flex flex-col items-start gap-1">
        {action}
        <ExportTruncationNotice
          rowCount={run.truncation.rowCount}
          total={run.truncation.total}
        />
      </div>
    );
  }

  return action;
};
