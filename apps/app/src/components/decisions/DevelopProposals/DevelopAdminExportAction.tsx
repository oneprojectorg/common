'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { Checkbox } from '@op/sense/Checkbox';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@op/sense/Field';
import { useId, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ExportProposalsDialog } from '../ExportProposalsDialog';
import { FilterBarActions } from '../FilterBar';
import { useExportProposalsRun } from '../useExportProposalsRun';
import {
  DEFAULT_DEVELOP_EXPORT_SELECTION,
  type DevelopExportSelection,
  getDevelopExportInput,
} from './developExportSelection';

/**
 * The develop screen's export: a dialog where the admin adds the contributing
 * proposals and their reviews to the file.
 */
export function DevelopAdminExportAction({
  processInstanceId,
}: {
  processInstanceId: string;
}) {
  const t = useTranslations('decisions.develop');
  const exportEnabled = useFeatureFlag('export-feature') ?? false;
  const [isOpen, setIsOpen] = useState(false);
  const [selection, setSelection] = useState(DEFAULT_DEVELOP_EXPORT_SELECTION);
  // Above the flag check for the rules of hooks; it reads nothing until a run starts.
  const run = useExportProposalsRun({ processInstanceId });

  if (!exportEnabled) {
    return null;
  }

  return (
    <FilterBarActions>
      <ExportProposalsDialog
        open={isOpen}
        onOpenChange={setIsOpen}
        run={run}
        input={getDevelopExportInput(selection)}
        description={t('exportDescription')}
      >
        <DevelopExportIncludeFields
          selection={selection}
          onSelectionChange={setSelection}
          disabled={
            run.status === 'running' ||
            (run.status === 'idle' && run.isStarting)
          }
        />
      </ExportProposalsDialog>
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
  const t = useTranslations('decisions.develop');
  const id = useId();
  const sourcesId = `${id}-sources`;
  const reviewsId = `${id}-reviews`;

  return (
    <FieldSet>
      <FieldLegend variant="label">{t('exportIncludeLabel')}</FieldLegend>
      <FieldGroup className="gap-3">
        <Field orientation="horizontal" data-disabled={disabled}>
          <Checkbox
            id={sourcesId}
            checked={selection.includeSources}
            disabled={disabled}
            aria-describedby={`${sourcesId}-description`}
            // Reviews start unchecked each time the sources come back.
            onCheckedChange={(checked) =>
              onSelectionChange({
                includeSources: checked,
                includeReviews: false,
              })
            }
          />
          <FieldContent>
            <FieldLabel id={`${sourcesId}-label`} htmlFor={sourcesId}>
              {t('exportSourcesLabel')}
            </FieldLabel>
            <FieldDescription id={`${sourcesId}-description`}>
              {t('exportSourcesDescription')}
            </FieldDescription>
          </FieldContent>
        </Field>
        {selection.includeSources ? (
          <FieldGroup
            role="group"
            aria-labelledby={`${sourcesId}-label`}
            className="ps-6"
          >
            <Field orientation="horizontal" data-disabled={disabled}>
              <Checkbox
                id={reviewsId}
                checked={selection.includeReviews}
                disabled={disabled}
                aria-describedby={`${reviewsId}-description`}
                onCheckedChange={(checked) =>
                  onSelectionChange({ ...selection, includeReviews: checked })
                }
              />
              <FieldContent>
                <FieldLabel htmlFor={reviewsId}>
                  {t('exportReviewsLabel')}
                </FieldLabel>
                <FieldDescription id={`${reviewsId}-description`}>
                  {t('exportReviewsDescription')}
                </FieldDescription>
              </FieldContent>
            </Field>
          </FieldGroup>
        ) : null}
      </FieldGroup>
    </FieldSet>
  );
}
