'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';

import { useTranslations } from '@/lib/i18n';

import {
  ExportProposalsButton,
  type ExportProposalsButtonProps,
} from '../ExportProposalsButton';
import { FilterBarActions } from '../FilterBar';

// Developed proposals are sorted by this review answer outside the platform.
// The selection moves to the export dialog once that exists.
const DEVELOP_EXPORT_REVIEW_FIELDS: ExportProposalsButtonProps['reviewFields'] =
  [{ key: 'department' }];

export function DevelopAdminExportAction({
  processInstanceId,
}: {
  processInstanceId: string;
}) {
  const t = useTranslations();
  const exportEnabled = useFeatureFlag('export-feature') ?? false;

  if (!exportEnabled) {
    return null;
  }

  return (
    <FilterBarActions>
      <ExportProposalsButton
        processInstanceId={processInstanceId}
        reviewFields={DEVELOP_EXPORT_REVIEW_FIELDS}
        label={t('Export')}
      />
    </FilterBarActions>
  );
}
