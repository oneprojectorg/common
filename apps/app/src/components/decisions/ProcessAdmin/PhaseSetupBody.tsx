'use client';

import type { PhaseRules } from '@op/api/encoders';
import {
  type ProposalTemplateSchema,
  type ResultsDisplay,
  getResultsDisplay,
} from '@op/common/client';
import { Button } from '@op/sense/Button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@op/sense/Card';
import { OptionBox } from '@op/sense/OptionBox';
import { RadioGroup, RadioGroupItem } from '@op/sense/RadioGroup';
import { useCallback, useId, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { type CategorySettings, ensureTitleField } from '../proposalTemplate';
import { AdminEmptyState } from './AdminEmptyState';
import { PhaseFormEditor } from './PhaseFormEditor';
import type { AdminPhaseKind } from './adminPhaseKind';

export function PhaseSetupBody({
  kind,
  rules,
  savedRules,
  form,
  categorySettings,
  disabled,
  isFormDisabled,
  formNotice,
  onRulesChange,
  onFormChange,
}: {
  kind: AdminPhaseKind;
  rules: PhaseRules;
  savedRules: PhaseRules;
  form: ProposalTemplateSchema | undefined;
  categorySettings: CategorySettings;
  disabled: boolean;
  isFormDisabled: boolean;
  /** Why the form cannot be changed, when the rest of the phase still can. */
  formNotice: string | null;
  onRulesChange: (patch: PhaseRules) => void;
  onFormChange: (form: ProposalTemplateSchema) => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const titleId = useId();
  const noticeId = useId();

  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle id={titleId}>{t(`phaseBodyTitle${kind}`)}</CardTitle>
        <CardDescription>{t(`phaseBodyDescription${kind}`)}</CardDescription>
      </CardHeader>
      <CardContent>
        <PhaseSetupContent
          kind={kind}
          titleId={titleId}
          rules={rules}
          savedRules={savedRules}
          form={form}
          categorySettings={categorySettings}
          disabled={disabled}
          isFormDisabled={isFormDisabled}
          formNotice={formNotice}
          noticeId={noticeId}
          onRulesChange={onRulesChange}
          onFormChange={onFormChange}
        />
      </CardContent>
    </Card>
  );
}

function PhaseSetupContent({
  kind,
  titleId,
  rules,
  savedRules,
  form,
  categorySettings,
  disabled,
  isFormDisabled,
  formNotice,
  noticeId,
  onRulesChange,
  onFormChange,
}: {
  kind: AdminPhaseKind;
  titleId: string;
  rules: PhaseRules;
  savedRules: PhaseRules;
  form: ProposalTemplateSchema | undefined;
  categorySettings: CategorySettings;
  disabled: boolean;
  isFormDisabled: boolean;
  formNotice: string | null;
  noticeId: string;
  onRulesChange: (patch: PhaseRules) => void;
  onFormChange: (form: ProposalTemplateSchema) => void;
}) {
  const [isFormStarted, setIsFormStarted] = useState(false);
  const clearFormStarted = useCallback(() => setIsFormStarted(false), []);
  const startForm = (next: ProposalTemplateSchema) => {
    setIsFormStarted(true);
    onFormChange(next);
  };

  switch (kind) {
    case 'Results':
      return (
        <ResultsDisplayField
          labelledBy={titleId}
          rules={rules}
          savedRules={savedRules}
          disabled={disabled}
          onRulesChange={onRulesChange}
        />
      );
    case 'Vote':
      return <PhaseVotingSetup />;
    case 'Collect':
      return (
        <div
          role="group"
          aria-labelledby={titleId}
          aria-describedby={formNotice ? noticeId : undefined}
          className="flex flex-col gap-3"
        >
          <p
            id={noticeId}
            aria-live="polite"
            className={formNotice ? 'text-muted-foreground' : 'sr-only'}
          >
            {formNotice}
          </p>
          {form ? (
            <PhaseFormEditor
              form={form}
              categorySettings={categorySettings}
              disabled={isFormDisabled}
              shouldFocusAddField={isFormStarted}
              onAddFieldFocused={clearFormStarted}
              onFormChange={onFormChange}
            />
          ) : (
            <PhaseFormNotFound
              onStart={isFormDisabled ? undefined : startForm}
            />
          )}
        </div>
      );
    case 'Develop':
    case 'Review':
      return <SetupComingLater />;
  }
}

function PhaseFormNotFound({
  onStart,
}: {
  onStart?: (form: ProposalTemplateSchema) => void;
}) {
  const t = useTranslations();

  return (
    <AdminEmptyState
      title={t('decisions.processAdmin.phaseFormNotFound')}
      action={
        onStart ? (
          <Button
            variant="outline"
            onClick={() =>
              onStart(
                ensureTitleField(
                  { type: 'object', properties: {} },
                  t('decisions.processBuilder.proposalTitleLabel'),
                ),
              )
            }
          >
            {t('decisions.processAdmin.phaseFormStart')}
          </Button>
        ) : null
      }
    />
  );
}

function PhaseVotingSetup() {
  return <SetupComingLater />;
}

function SetupComingLater() {
  const t = useTranslations('decisions.processAdmin');

  return (
    <AdminEmptyState
      title={t('phaseSetupLaterTitle')}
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
  rules,
  savedRules,
  disabled,
  onRulesChange,
}: {
  labelledBy: string;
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
          label={t(option.label)}
          description={t(option.description)}
          className="rounded-xl p-4"
        />
      ))}
    </RadioGroup>
  );
}
