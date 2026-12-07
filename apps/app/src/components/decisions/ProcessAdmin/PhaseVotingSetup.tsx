'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import type { DecisionPhase, PhaseRules } from '@op/api/encoders';
import {
  findVoterBudgetUnit,
  getUnitLabel,
  getVoterCostField,
} from '@op/common/client';
import { NumberField } from '@op/sense/NumberField';
import { OptionBox } from '@op/sense/OptionBox';
import { RadioGroup, RadioGroupItem } from '@op/sense/RadioGroup';
import { Skeleton } from '@op/sense/Skeleton';
import { Suspense, useId } from 'react';

import { useTranslations } from '@/lib/i18n';

import { isRecord } from '../proposalEditor/customFormSchema';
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

export function PhaseVotingSetup({
  labelledBy,
  budgetSource,
  rules,
  savedRules,
  isUnderWay,
  disabled,
  onRulesChange,
}: {
  labelledBy: string;
  budgetSource: VoterBudgetSource;
  rules: PhaseRules;
  savedRules: PhaseRules;
  isUnderWay: boolean;
  disabled: boolean;
  onRulesChange: (patch: PhaseRules) => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const id = useId();
  const method = getVotingMethod(rules);
  const errors = getVotingSetupErrors(rules);
  const isDisabled = disabled || isUnderWay;
  const budgetProps = {
    id: `${id}-budget`,
    rules,
    error: errors.voterBudget,
    disabled: isDisabled,
    onRulesChange,
  };

  return (
    <div className="flex flex-col gap-6">
      {isUnderWay && !disabled ? (
        <p className="text-sm text-muted-foreground">{t('votingUnderWay')}</p>
      ) : null}
      <RadioGroup
        value={method}
        onValueChange={(value) => {
          const next = VOTING_METHODS.find((option) => option === value);
          if (next) {
            onRulesChange(getVotingMethodPatch({ method: next, savedRules }));
          }
        }}
        disabled={isDisabled}
        aria-labelledby={labelledBy}
        className="gap-3"
      >
        {VOTING_METHODS.map((option) => (
          <OptionBox
            key={option}
            htmlFor={`${id}-${option}`}
            control={
              <RadioGroupItem
                id={`${id}-${option}`}
                value={option}
                disabled={option === 'rank' && method !== 'rank'}
              />
            }
            label={t(METHOD_COPY[option].label)}
            description={t(METHOD_COPY[option].description)}
            className="rounded-xl p-4"
          />
        ))}
      </RadioGroup>
      {method === 'knapsack' ? (
        <APIErrorBoundary
          fallbacks={{ default: () => <VoterBudgetField {...budgetProps} /> }}
        >
          <Suspense fallback={<Skeleton className="h-16 w-48" />}>
            <PricedVoterBudgetField
              {...budgetProps}
              budgetSource={budgetSource}
            />
          </Suspense>
        </APIErrorBoundary>
      ) : (
        <NumberField
          id={`${id}-votes`}
          label={t('votesPerPerson')}
          description={t('votesPerPersonDescription')}
          value={rules.voting?.maxVotesPerMember ?? null}
          onChange={(value) =>
            onRulesChange({
              voting: { maxVotesPerMember: value ?? undefined },
            })
          }
          errorMessage={
            errors.votesPerPerson ? t(errors.votesPerPerson) : undefined
          }
          disabled={isDisabled}
          inputMode="numeric"
          className="max-w-48"
        />
      )}
    </div>
  );
}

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

type VoterBudgetFieldProps = {
  id: string;
  rules: PhaseRules;
  error: 'voterBudgetInvalid' | undefined;
  disabled: boolean;
  onRulesChange: (patch: PhaseRules) => void;
};

function PricedVoterBudgetField({
  budgetSource: { processInstanceId, phases, instanceTemplate },
  ...props
}: VoterBudgetFieldProps & { budgetSource: VoterBudgetSource }) {
  const t = useTranslations('decisions.processAdmin');
  const forms = usePhaseProposalForms({ processInstanceId, phases });
  const voterCostField = getVoterCostField({ rules: props.rules });
  const unit = findVoterBudgetUnit({
    templates: phases.map(({ phaseId }) => forms.get(phaseId)).reverse(),
    voterCostField,
  });
  // The instance template reaches the client unchecked, so a field there only silences the notice; the server still checks it.
  const instanceFields = instanceTemplate?.properties;
  const isPricedByInstance =
    isRecord(instanceFields) && voterCostField in instanceFields;

  return (
    <VoterBudgetField
      {...props}
      prefixText={unit?.kind === 'currency' ? getUnitLabel(unit) : undefined}
      notice={unit || isPricedByInstance ? undefined : t('voterBudgetNoField')}
    />
  );
}

function VoterBudgetField({
  id,
  rules,
  error,
  disabled,
  onRulesChange,
  prefixText,
  notice,
}: VoterBudgetFieldProps & { prefixText?: string; notice?: string }) {
  const t = useTranslations('decisions.processAdmin');

  return (
    <div className="flex flex-col gap-2">
      <NumberField
        id={id}
        label={t('voterBudget')}
        description={t('voterBudgetDescription')}
        value={rules.voting?.voterBudget ?? null}
        onChange={(value) =>
          onRulesChange({
            voting:
              value === null
                ? {
                    voterBudget: undefined,
                    voterCostField: getVoterCostField({ rules }),
                  }
                : { voterBudget: value },
          })
        }
        errorMessage={error ? t(error) : undefined}
        prefixText={prefixText}
        disabled={disabled}
        className="max-w-64"
      />
      {notice ? (
        <p className="text-sm text-muted-foreground">{notice}</p>
      ) : null}
    </div>
  );
}
