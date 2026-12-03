'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { ProposalStatus } from '@op/api/encoders';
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
import { Suspense, useId, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ExportProposalDetailsField } from '../ExportProposalDetailsField';
import {
  ExportProposalsDialog,
  ExportProposalsOptionsStep,
  ExportProposalsStepError,
  ExportProposalsStepSkeleton,
} from '../ExportProposalsDialog';
import { ExportProposalsFieldsStep } from '../ExportProposalsFieldsStep';
import { ExportProposalsRunAction } from '../ExportProposalsRunAction';
import { FilterBarActions } from '../FilterBar';
import {
  getChosenProposalExportFieldKeys,
  getListedProposalExportFields,
} from '../proposalExportFields';
import {
  type ExportProposalsRunState,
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
 * The develop screen's export: a dialog where the admin chooses the fields of
 * the developed proposals and adds the contributing proposals and their reviews
 * to the file.
 */
export function DevelopAdminExportAction({
  processInstanceId,
  phaseId,
}: {
  processInstanceId: string;
  phaseId: string | undefined;
}) {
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
        <APIErrorBoundary
          fallbacks={{ default: () => <ExportProposalsStepError /> }}
        >
          <Suspense fallback={<ExportProposalsStepSkeleton />}>
            <DevelopExportStepSuspense
              processInstanceId={processInstanceId}
              phaseId={phaseId}
              run={run}
              step={step}
              onStepChange={setStep}
              selection={selection}
              onSelectionChange={setSelection}
              proposalCount={proposalsCount?.total}
            />
          </Suspense>
        </APIErrorBoundary>
      </ExportProposalsDialog>
    </FilterBarActions>
  );
}

function DevelopExportStepSuspense({
  processInstanceId,
  phaseId,
  run,
  step,
  onStepChange,
  selection,
  onSelectionChange,
  proposalCount,
}: {
  processInstanceId: string;
  phaseId: string | undefined;
  run: ExportProposalsRunState;
  step: DevelopExportStep;
  onStepChange: (step: DevelopExportStep) => void;
  selection: DevelopExportSelection;
  onSelectionChange: (selection: DevelopExportSelection) => void;
  proposalCount?: number;
}) {
  const t = useTranslations();
  const [{ proposalTemplate }] =
    trpc.decision.getPhaseProposalTemplate.useSuspenseQuery({
      processInstanceId,
      phaseId,
    });

  const proposalFields = getListedProposalExportFields(proposalTemplate);
  const input = getDevelopExportInput({ selection, proposalTemplate });

  const runAction = (
    <ExportProposalsRunAction run={run} input={input} label={t('Export')} />
  );
  const isChoosingFields = selection.proposalFieldsChoice === 'chosen';
  // A run under way or finished keeps its action, so its progress and its file
  // stay in sight.
  const isRunIdle = run.status === 'idle' && !run.isStarting;

  if (step === 'fields') {
    return (
      <ExportProposalsFieldsStep
        run={run}
        fields={proposalFields}
        chosenKeys={selection.chosenProposalFieldKeys}
        onChosenKeysChange={(chosenProposalFieldKeys) =>
          onSelectionChange({ ...selection, chosenProposalFieldKeys })
        }
        onBack={() => onStepChange('options')}
        primaryAction={runAction}
      />
    );
  }

  return (
    <ExportProposalsOptionsStep
      run={run}
      description={t('decisions.develop.exportDescription')}
      proposalCount={proposalCount}
      primaryAction={
        isChoosingFields && isRunIdle ? (
          <Button onClick={() => onStepChange('fields')}>{t('Next')}</Button>
        ) : (
          runAction
        )
      }
    >
      <DevelopExportIncludeFields
        selection={selection}
        onSelectionChange={onSelectionChange}
        disabled={isExportRunInProgress(run)}
      />
      <ExportProposalDetailsField
        value={selection.proposalFieldsChoice}
        onValueChange={(proposalFieldsChoice) =>
          onSelectionChange({ ...selection, proposalFieldsChoice })
        }
        fieldCount={proposalFields.length}
        chosenCount={
          getChosenProposalExportFieldKeys({
            fields: proposalFields,
            chosenKeys: selection.chosenProposalFieldKeys,
          }).length
        }
        hint={t('decisions.proposals.exportProposalFieldsHint')}
        disabled={isExportRunInProgress(run)}
      />
    </ExportProposalsOptionsStep>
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
