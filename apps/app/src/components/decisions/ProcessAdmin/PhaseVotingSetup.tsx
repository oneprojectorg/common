'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import type { DecisionPhase, PhaseRules } from '@op/api/encoders';
import {
  getUnitLabel,
  getVoterBudgetUnit,
  getVoterCostField,
  readProposalTemplate,
} from '@op/common/client';
import { NumberField } from '@op/sense/NumberField';
import { OptionBox } from '@op/sense/OptionBox';
import { RadioGroup, RadioGroupItem } from '@op/sense/RadioGroup';
import { Skeleton } from '@op/sense/Skeleton';
import { Suspense, useId, useState } from 'react';

import { type TranslationKey, useTranslations } from '@/lib/i18n';

import { AdminFieldErrors, getErrorAria } from './AdminFieldErrors';
import { usePhaseProposalForms } from './usePhaseProposalForms';
import {
  VOTING_METHODS,
  type VotingMethod,
  getVotingMethod,
  getVotingMethodPatch,
  getVotingSetupErrors,
} from './votingMethod';

/** Where a voter's budget is priced: the forms of this phase and the ones before it (nearest last), then the instance template. */
export interface VoterBudgetSource {
  processInstanceId: string;
  phases: Pick<DecisionPhase, 'phaseId' | 'rules'>[];
  instanceTemplate: Record<string, unknown> | undefined;
}

type VoterBudgetFieldProps = {
  id: string;
  rules: PhaseRules;
  errors: TranslationKey[] | undefined;
  disabled: boolean;
  readOnly: boolean;
  describedBy: string | undefined;
  onRulesChange: (patch: PhaseRules) => void;
};

export function PhaseVotingSetup({
  labelledBy,
  budgetSource,
  rules,
  savedRules,
  isUnderWay,
  disabled,
  saveAttempt,
  onRulesChange,
}: {
  labelledBy: string;
  budgetSource: VoterBudgetSource;
  rules: PhaseRules;
  savedRules: PhaseRules;
  isUnderWay: boolean;
  disabled: boolean;
  saveAttempt: number;
  onRulesChange: (patch: PhaseRules) => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const id = useId();
  const method = getVotingMethod(rules);
  const errors = getVotingSetupErrors(rules);
  // Like a field added after a save attempt, a method picked after one stays quiet until the next.
  const [seenSaveAttempt, setSeenSaveAttempt] = useState(0);
  const [checkedMethod, setCheckedMethod] = useState<VotingMethod | null>(null);
  if (seenSaveAttempt !== saveAttempt) {
    setSeenSaveAttempt(saveAttempt);
    setCheckedMethod(method);
  } else if (checkedMethod !== null && checkedMethod !== method) {
    setCheckedMethod(null);
  }
  const reveal = (key: keyof typeof errors): TranslationKey[] | undefined => {
    const error = errors[key];
    if (saveAttempt === 0 || method !== checkedMethod) {
      return undefined;
    }
    return error ? [`decisions.processAdmin.${error}`] : [];
  };
  const votesErrors = reveal('votesPerPerson');
  const isLocked = isUnderWay && !disabled;
  const noteId = `${id}-under-way`;
  const lockedNoteId = isLocked ? noteId : undefined;
  const savedMethod = getVotingMethod(savedRules);
  const isRankChoiceEnabled = useFeatureFlag('rank-choice');
  // A phase saved as ranked keeps the option, or the group would show none selected.
  const visibleMethods = VOTING_METHODS.filter(
    (option) =>
      option !== 'rank' || isRankChoiceEnabled || savedMethod === 'rank',
  );
  const budgetProps = {
    id: `${id}-budget`,
    rules,
    errors: reveal('voterBudget'),
    disabled,
    readOnly: isLocked,
    describedBy: lockedNoteId,
    onRulesChange,
  };

  return (
    <div className="flex flex-col gap-6">
      {isLocked ? (
        <p id={noteId} className="text-sm text-muted-foreground">
          {t('votingUnderWay')}
        </p>
      ) : null}
      <RadioGroup
        value={method}
        onValueChange={(value) => {
          const next = VOTING_METHODS.find((option) => option === value);
          if (next) {
            onRulesChange(getVotingMethodPatch({ method: next, savedRules }));
          }
        }}
        disabled={disabled}
        readOnly={isLocked}
        aria-labelledby={labelledBy}
        aria-describedby={lockedNoteId}
        className="gap-3"
      >
        {visibleMethods.map((option) => (
          <div
            key={option}
            className="rounded-xl border border-input bg-background transition-colors has-data-checked:border-primary has-data-checked:bg-accent has-data-checked:text-accent-foreground"
          >
            <OptionBox
              htmlFor={`${id}-${option}`}
              control={
                <RadioGroupItem
                  id={`${id}-${option}`}
                  value={option}
                  disabled={option === 'rank' && savedMethod !== 'rank'}
                />
              }
              label={t(METHOD_COPY[option].label)}
              description={t(METHOD_COPY[option].description)}
              className="rounded-xl border-0 bg-transparent p-4 has-data-checked:bg-transparent"
            />
            {option === method ? (
              // Arrow keys at the edge of a text box would otherwise move the radio group to another method.
              <div
                className="-mt-1 ps-11 pe-4 pb-4"
                onKeyDown={(event) => {
                  if (RADIO_GROUP_KEYS.has(event.key)) {
                    event.stopPropagation();
                  }
                }}
              >
                {method === 'knapsack' ? (
                  <APIErrorBoundary
                    fallbacks={{
                      default: () => <VoterBudgetField {...budgetProps} />,
                    }}
                  >
                    <Suspense fallback={<Skeleton className="h-16 max-w-48" />}>
                      <PricedVoterBudgetFieldSuspense
                        {...budgetProps}
                        budgetSource={budgetSource}
                      />
                    </Suspense>
                  </APIErrorBoundary>
                ) : (
                  <div className="flex flex-col gap-1">
                    <NumberField
                      id={`${id}-votes`}
                      label={t('votesPerPerson')}
                      description={t('votesPerPersonDescription')}
                      placeholder={t('votesPerPersonPlaceholder')}
                      value={rules.voting?.maxVotesPerMember ?? null}
                      onChange={(value) =>
                        onRulesChange({
                          voting: { maxVotesPerMember: value ?? undefined },
                        })
                      }
                      disabled={disabled}
                      readOnly={isLocked}
                      {...getErrorAria(
                        `${id}-votes-shown-error`,
                        votesErrors,
                        lockedNoteId,
                      )}
                      inputMode="numeric"
                      inputGroupClassName="max-w-32"
                    />
                    <AdminFieldErrors
                      id={`${id}-votes-shown-error`}
                      errors={votesErrors}
                    />
                  </div>
                )}
              </div>
            ) : null}
          </div>
        ))}
      </RadioGroup>
    </div>
  );
}

const RADIO_GROUP_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
]);

const METHOD_COPY = {
  simple: {
    label: 'voteMethodSimple',
    description: 'voteMethodSimpleDescription',
  },
  knapsack: {
    label: 'voteMethodKnapsack',
    description: 'voteMethodKnapsackDescription',
  },
  rank: {
    label: 'voteMethodRank',
    description: 'voteMethodRankDescription',
  },
} as const satisfies Record<
  VotingMethod,
  { label: string; description: string }
>;

function PricedVoterBudgetFieldSuspense({
  budgetSource: { processInstanceId, phases, instanceTemplate },
  ...props
}: VoterBudgetFieldProps & { budgetSource: VoterBudgetSource }) {
  const t = useTranslations('decisions.processAdmin');
  const forms = usePhaseProposalForms({ processInstanceId, phases });
  const voterCostField = getVoterCostField({ rules: props.rules });
  const unit = getVoterBudgetUnit({
    templates: [
      ...phases.map(({ phaseId }) => forms.get(phaseId)).reverse(),
      readProposalTemplate({ proposalTemplate: instanceTemplate }),
    ],
    voterCostField,
  });

  return (
    <VoterBudgetField
      {...props}
      prefixText={unit?.kind === 'currency' ? getUnitLabel(unit) : undefined}
      notice={unit ? undefined : t('voterBudgetNoField')}
    />
  );
}

function VoterBudgetField({
  id,
  rules,
  errors,
  disabled,
  readOnly,
  describedBy,
  onRulesChange,
  prefixText,
  notice,
}: VoterBudgetFieldProps & { prefixText?: string; notice?: string }) {
  const t = useTranslations('decisions.processAdmin');
  const hasErrors = Boolean(errors?.length);

  return (
    <div className="flex flex-col gap-1">
      <NumberField
        id={id}
        label={t('voterBudget')}
        placeholder={t('voterBudgetPlaceholder')}
        value={rules.voting?.voterBudget ?? null}
        onChange={(value) => {
          onRulesChange({
            voting:
              value === null
                ? {
                    voterBudget: undefined,
                    voterCostField: getVoterCostField({ rules }),
                  }
                : { voterBudget: value },
          });
        }}
        errorMessage={hasErrors ? undefined : notice}
        prefixText={prefixText}
        disabled={disabled}
        readOnly={readOnly}
        {...getErrorAria(`${id}-shown-error`, errors, describedBy)}
        inputMode="numeric"
        inputGroupClassName="max-w-48"
      />
      <AdminFieldErrors id={`${id}-shown-error`} errors={errors} />
    </div>
  );
}
