'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { trpc } from '@op/api/client';
import { ProposalStatus } from '@op/api/encoders';
import type { ProposalTemplateSchema } from '@op/common/client';
import { Button } from '@op/sense/Button';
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

import { ExportProposalDetailsField } from '../ExportProposalDetailsField';
import {
  ExportProposalsDialog,
  ExportProposalsOptionsStep,
} from '../ExportProposalsDialog';
import { ExportProposalsFieldsStep } from '../ExportProposalsFieldsStep';
import { ExportProposalsRunAction } from '../ExportProposalsRunAction';
import { FilterBarActions } from '../FilterBar';
import {
  getChosenProposalExportFieldKeys,
  getListedProposalExportFields,
} from '../proposalExportFields';
import {
  isExportRunInProgress,
  useExportProposalsRun,
} from '../useExportProposalsRun';
import {
  DEFAULT_DEVELOP_EXPORT_SELECTION,
  type DevelopExportSelection,
  getDevelopExportInput,
} from './developExportSelection';

type DevelopExportStep = 'options' | 'fields';

/**
 * The develop screen's export: a dialog where the admin adds the contributing
 * proposals, their fields and their reviews to the file.
 */
export function DevelopAdminExportAction({
  processInstanceId,
  phaseId,
  proposalTemplate,
}: {
  processInstanceId: string;
  phaseId: string | undefined;
  /** The template of the contributing proposals. */
  proposalTemplate: ProposalTemplateSchema | null | undefined;
}) {
  const t = useTranslations();
  const exportEnabled = useFeatureFlag('export-feature') ?? false;
  const [isOpen, setIsOpen] = useState(false);
  const [step, setStep] = useState<DevelopExportStep>('options');
  const [selection, setSelection] = useState(DEFAULT_DEVELOP_EXPORT_SELECTION);
  // The same input as the header's unfiltered count, so both share one request.
  const { data: proposalsCount } = trpc.decision.listProposals.useQuery(
    {
      processInstanceId,
      phaseId,
      status: ProposalStatus.SUBMITTED,
      limit: 1,
    },
    { enabled: exportEnabled },
  );
  // Above the flag check for the rules of hooks; it reads nothing until a run starts.
  const run = useExportProposalsRun({ processInstanceId });

  if (!exportEnabled) {
    return null;
  }

  const sourceFields = getListedProposalExportFields(proposalTemplate);
  const input = getDevelopExportInput({ selection, sourceFields });

  const runAction = (
    <ExportProposalsRunAction run={run} input={input} label={t('Export')} />
  );
  const isChoosingFields =
    selection.includeSources && selection.sourceFieldsChoice === 'chosen';
  // A run under way or finished keeps its action, so its progress and its file
  // stay in sight.
  const isRunIdle = run.status === 'idle' && !run.isStarting;

  const handleDialogOpenChange = (open: boolean) => {
    // Reset on open, not on close, so the closing dialog does not change step.
    if (open) {
      setStep('options');
    }
    setIsOpen(open);
  };

  return (
    <FilterBarActions>
      <ExportProposalsDialog
        open={isOpen}
        onOpenChange={handleDialogOpenChange}
      >
        {step === 'fields' ? (
          <ExportProposalsFieldsStep
            run={run}
            fields={sourceFields}
            chosenKeys={selection.chosenSourceFieldKeys}
            onChosenKeysChange={(chosenSourceFieldKeys) =>
              setSelection({ ...selection, chosenSourceFieldKeys })
            }
            onBack={() => setStep('options')}
            primaryAction={runAction}
          />
        ) : (
          <ExportProposalsOptionsStep
            run={run}
            description={t('decisions.develop.exportDescription')}
            proposalCount={proposalsCount?.total}
            primaryAction={
              isChoosingFields && isRunIdle ? (
                <Button onClick={() => setStep('fields')}>{t('Next')}</Button>
              ) : (
                runAction
              )
            }
          >
            <DevelopExportIncludeFields
              selection={selection}
              onSelectionChange={setSelection}
              disabled={isExportRunInProgress(run)}
            />
            {selection.includeSources ? (
              <ExportProposalDetailsField
                value={selection.sourceFieldsChoice}
                onValueChange={(sourceFieldsChoice) =>
                  setSelection({ ...selection, sourceFieldsChoice })
                }
                fieldCount={sourceFields.length}
                chosenCount={
                  getChosenProposalExportFieldKeys({
                    fields: sourceFields,
                    choice: 'chosen',
                    chosenKeys: selection.chosenSourceFieldKeys,
                  }).length
                }
                hint={t('decisions.develop.exportSourceFieldsHint')}
                disabled={isExportRunInProgress(run)}
              />
            ) : null}
          </ExportProposalsOptionsStep>
        )}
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
    // `gap-1` under the legend's own margin: a checkbox group sits 4px lower
    // than a single control.
    <FieldSet className="gap-1">
      <FieldLegend variant="label" className="text-sm">
        {t('exportIncludeLabel')}
      </FieldLegend>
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
                ...selection,
                includeSources: checked,
                includeReviews: false,
              })
            }
          />
          <FieldContent className="gap-0">
            <FieldLabel
              id={`${sourcesId}-label`}
              htmlFor={sourcesId}
              className="font-normal"
            >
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
              <FieldContent className="gap-0">
                <FieldLabel htmlFor={reviewsId} className="font-normal">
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
