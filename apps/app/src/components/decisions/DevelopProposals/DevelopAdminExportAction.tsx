'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';

import { ExportProposalsButton } from '../ExportProposalsButton';
import { FilterBarActions } from '../FilterBar';

export function DevelopAdminExportAction({
  processInstanceId,
}: {
  processInstanceId: string;
}) {
  const exportEnabled = useFeatureFlag('export-feature') ?? false;

  if (!exportEnabled) {
    return null;
  }

  return (
    <FilterBarActions>
      <ExportProposalsButton processInstanceId={processInstanceId} />
    </FilterBarActions>
  );
}
