'use client';

import type { PhaseRules } from '@op/api/encoders';
import {
  type ProcessNoun,
  type FormJsonSchema,
  type ResultsDisplay,
  getResultsDisplay,
  resolveReviewSettings,
} from '@op/common/client';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@op/sense/Card';
import { OptionBox } from '@op/sense/OptionBox';
import { RadioGroup, RadioGroupItem } from '@op/sense/RadioGroup';
import { useId } from 'react';

import { useTranslations } from '@/lib/i18n';

import type { CategorySettings } from '../proposalFormSchema';
import type { RubricUpdate } from '../reviewFormSchema';
import { AdminEmptyState } from './AdminEmptyState';
import type { FieldDeleteBlock } from './AdminFieldCard';
import { PhaseFormEditor } from './PhaseFormEditor';
import { PhaseFormPreview } from './PhaseFormPreview';
import type { ReviewsConfig } from './PhaseOptionsCard';
import { PhaseRubricEditor } from './PhaseRubricEditor';
import { PhaseRubricPreview } from './PhaseRubricPreview';
import { PhaseVotingSetup, type VoterBudgetSource } from './PhaseVotingSetup';
import type { AdminPhaseKind } from './adminPhaseKind';

export function PhaseSetupBody({
  processInstanceId,
  decisionProfileId,
  kind,
  noun,
  budgetSource,
  isCurrentPhase,
  rules,
  savedRules,
  form,
  budgetDeleteBlock,
  categorySettings,
  disabled,
  saveAttempt,
  onRulesChange,
  onFormChange,
  rubric,
  savedRubric,
  onRubricChange,
  reviewsConfig,
}: {
  processInstanceId: string;
  /** The decision's profile, which scopes the form preview's location field. */
  decisionProfileId: string;
  kind: AdminPhaseKind;
  noun: ProcessNoun;
  budgetSource: VoterBudgetSource;
  isCurrentPhase: boolean;
  rules: PhaseRules;
  savedRules: PhaseRules;
  form: FormJsonSchema | undefined;
  budgetDeleteBlock?: FieldDeleteBlock;
  categorySettings: CategorySettings;
  disabled: boolean;
  saveAttempt: number;
  onRulesChange: (patch: PhaseRules) => void;
  onFormChange: (form: FormJsonSchema) => void;
  rubric: FormJsonSchema;
  savedRubric: FormJsonSchema;
  onRubricChange: (update: RubricUpdate) => void;
  reviewsConfig: ReviewsConfig;
}) {
  const t = useTranslations('decisions.processAdmin');
  const titleId = useId();

  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle id={titleId}>
          {t(`phaseBodyTitle${kind}`, { noun })}
        </CardTitle>
        <CardDescription>
          {t(`phaseBodyDescription${kind}`, { noun })}
        </CardDescription>
        {kind === 'Review' ? (
          <CardAction>
            <PhaseRubricPreview
              noun={noun}
              rubric={rubric}
              anonymousFeedback={
                resolveReviewSettings(
                  {
                    config: reviewsConfig,
                    phases: [{ phaseId: 'phase', rules }],
                  },
                  'phase',
                ).anonymousFeedback
              }
              isLocked={disabled}
            />
          </CardAction>
        ) : null}
        {kind === 'Collect' ? (
          <CardAction>
            <PhaseFormPreview
              noun={noun}
              form={form}
              decisionProfileId={decisionProfileId}
            />
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent>
        <PhaseSetupContent
          processInstanceId={processInstanceId}
          kind={kind}
          noun={noun}
          titleId={titleId}
          budgetSource={budgetSource}
          isCurrentPhase={isCurrentPhase}
          rules={rules}
          savedRules={savedRules}
          form={form}
          budgetDeleteBlock={budgetDeleteBlock}
          categorySettings={categorySettings}
          disabled={disabled}
          saveAttempt={saveAttempt}
          onRulesChange={onRulesChange}
          onFormChange={onFormChange}
          rubric={rubric}
          savedRubric={savedRubric}
          onRubricChange={onRubricChange}
        />
      </CardContent>
    </Card>
  );
}

function PhaseSetupContent({
  processInstanceId,
  kind,
  noun,
  titleId,
  budgetSource,
  isCurrentPhase,
  rules,
  savedRules,
  form,
  budgetDeleteBlock,
  categorySettings,
  disabled,
  saveAttempt,
  onRulesChange,
  onFormChange,
  rubric,
  savedRubric,
  onRubricChange,
}: {
  processInstanceId: string;
  kind: AdminPhaseKind;
  noun: ProcessNoun;
  titleId: string;
  budgetSource: VoterBudgetSource;
  isCurrentPhase: boolean;
  rules: PhaseRules;
  savedRules: PhaseRules;
  form: FormJsonSchema | undefined;
  budgetDeleteBlock?: FieldDeleteBlock;
  categorySettings: CategorySettings;
  disabled: boolean;
  saveAttempt: number;
  onRulesChange: (patch: PhaseRules) => void;
  onFormChange: (form: FormJsonSchema) => void;
  rubric: FormJsonSchema;
  savedRubric: FormJsonSchema;
  onRubricChange: (update: RubricUpdate) => void;
}) {
  switch (kind) {
    case 'Results':
      return (
        <ResultsDisplayField
          labelledBy={titleId}
          noun={noun}
          rules={rules}
          savedRules={savedRules}
          disabled={disabled}
          onRulesChange={onRulesChange}
        />
      );
    case 'Vote':
      return (
        <PhaseVotingSetup
          labelledBy={titleId}
          noun={noun}
          budgetSource={budgetSource}
          rules={rules}
          savedRules={savedRules}
          isUnderWay={isCurrentPhase}
          disabled={disabled}
          saveAttempt={saveAttempt}
          onRulesChange={onRulesChange}
        />
      );
    case 'Review':
      return (
        <PhaseRubricEditor
          processInstanceId={processInstanceId}
          rubric={rubric}
          savedRubric={savedRubric}
          disabled={disabled}
          saveAttempt={saveAttempt}
          onChange={onRubricChange}
        />
      );
    case 'Collect':
      return (
        <PhaseFormEditor
          form={form}
          budgetDeleteBlock={budgetDeleteBlock}
          categorySettings={categorySettings}
          disabled={disabled}
          saveAttempt={saveAttempt}
          onFormChange={onFormChange}
        />
      );
    case 'Develop':
      return <SetupComingLater />;
  }
}

function SetupComingLater() {
  const t = useTranslations('decisions.processAdmin');

  return (
    <AdminEmptyState
      title={t('phaseSetupLaterTitle')}
      titleClassName="font-sans text-base font-strong"
      description={t('phaseSetupLaterDescription')}
    />
  );
}

const RESULTS_DISPLAY_OPTIONS = [
  {
    value: 'titles',
    label: 'resultsDisplayTitles',
    description: 'resultsDisplayTitlesDescription',
  },
  {
    value: 'full',
    label: 'resultsDisplayFull',
    description: 'resultsDisplayFullDescription',
  },
] as const;

function ResultsDisplayField({
  labelledBy,
  noun,
  rules,
  savedRules,
  disabled,
  onRulesChange,
}: {
  labelledBy: string;
  noun: ProcessNoun;
  rules: PhaseRules;
  savedRules: PhaseRules;
  disabled: boolean;
  onRulesChange: (patch: PhaseRules) => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const id = useId();

  const choose = (display: ResultsDisplay) => {
    const isRestore = display === getResultsDisplay({ rules: savedRules });
    onRulesChange({
      results: {
        display: isRestore ? savedRules.results?.display : display,
      },
    });
  };

  return (
    <RadioGroup
      value={getResultsDisplay({ rules })}
      onValueChange={(value) => {
        const option = RESULTS_DISPLAY_OPTIONS.find(
          (candidate) => candidate.value === value,
        );
        if (option) {
          choose(option.value);
        }
      }}
      disabled={disabled}
      aria-labelledby={labelledBy}
      className="gap-3"
    >
      {RESULTS_DISPLAY_OPTIONS.map((option) => (
        <OptionBox
          key={option.value}
          htmlFor={`${id}-${option.value}`}
          control={
            <RadioGroupItem id={`${id}-${option.value}`} value={option.value} />
          }
          label={t(option.label, { noun })}
          description={t(option.description, { noun })}
          className="rounded-xl p-4"
        />
      ))}
    </RadioGroup>
  );
}
