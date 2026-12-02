'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { ProposalStatus } from '@op/api/encoders';
import { Suspense } from 'react';

import { ExportProposalsButton } from '../ExportProposalsButton';
import { FilterBarActions } from '../FilterBar';

// Developed proposals are sorted by this review answer outside the platform.
// The selection moves to the export dialog once that exists.
const DEVELOP_EXPORT_REVIEW_FIELDS = [{ key: 'department' }];

export function DevelopAdminExportAction({
  processInstanceId,
  phaseId,
}: {
  processInstanceId: string;
  phaseId: string | undefined;
}) {
  const exportEnabled = useFeatureFlag('export-feature') ?? false;

  if (!exportEnabled) {
    return null;
  }

  return (
    <FilterBarActions>
      <APIErrorBoundary fallbacks={{ default: () => null }}>
        <Suspense fallback={null}>
          <DevelopAdminExportButtonSuspense
            processInstanceId={processInstanceId}
            phaseId={phaseId}
          />
        </Suspense>
      </APIErrorBoundary>
    </FilterBarActions>
  );
}

// The entries tab's count read: during development the current phase holds
// only the submitted entries, which is what the export hands over.
function DevelopAdminExportButtonSuspense({
  processInstanceId,
  phaseId,
}: {
  processInstanceId: string;
  phaseId: string | undefined;
}) {
  const [{ total }] = trpc.decision.listProposals.useSuspenseQuery({
    processInstanceId,
    phaseId,
    status: ProposalStatus.SUBMITTED,
    limit: 1,
  });

  return (
    <ExportProposalsButton
      processInstanceId={processInstanceId}
      isListEmpty={total === 0}
      reviewFields={DEVELOP_EXPORT_REVIEW_FIELDS}
    />
  );
}
