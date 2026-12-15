'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import type { PhaseRules } from '@op/api/encoders';
import {
  allowsExternalBallots,
  canEditProposals,
  collectsProposals,
  hasOpenReviews,
  isReviewPhase,
  isVotingPhase,
  type ProcessNoun,
  resolveReviewSettings,
} from '@op/common/client';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@op/sense/AlertDialog';
import { Switch } from '@op/sense/Switch';
import { useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ToggleRow } from '@/components/layout/split/form/ToggleRow';

import { SettingsCard } from './ProcessAdminPhaseSettings';

export type ReviewsConfig = Parameters<
  typeof resolveReviewSettings
>[0]['config'];

type PhaseOption =
  | 'privateSubmissions'
  | 'editAfterSubmitting'
  | 'blindReview'
  | 'revisionRequests'
  | 'paperBallots';

export function PhaseOptionsCard({
  noun,
  rules,
  savedRules,
  hasLaterVote,
  reviewsConfig,
  disabled,
  onChange,
  isInviteOnly,
  onInviteOnlyChange,
}: {
  noun: ProcessNoun;
  rules: PhaseRules;
  savedRules: PhaseRules;
  /** A phase after this one takes votes, so this phase can print the ballot of that vote. */
  hasLaterVote: boolean;
  /** The process-wide review settings older decisions keep; a review rule the phase leaves unset falls back to them. */
  reviewsConfig: ReviewsConfig;
  disabled: boolean;
  onChange: (patch: PhaseRules) => void;
  /** Kept out of `rules`: the flag is a field of the phase's row. */
  isInviteOnly: boolean;
  onInviteOnlyChange: (isInviteOnly: boolean) => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tBuilder = useTranslations('decisions.processBuilder');
  const tPaperBallot = useTranslations('paperBallot');
  const tShared = useTranslations();
  const isPaperBallotsEnabled = useFeatureFlag('paper-ballots');
  const [isConfirmingOpenReviews, setIsConfirmingOpenReviews] = useState(false);
  const options = getPhaseOptions(savedRules, {
    isPaperBallotsEnabled,
    hasLaterVote,
  });
  const getLabel = (option: PhaseOption) => {
    switch (option) {
      case 'paperBallots':
        return tPaperBallot('phaseSettingLabel');
      default:
        return t(`phaseOption.${option}`);
    }
  };
  const getDescription = (option: PhaseOption) => {
    switch (option) {
      case 'paperBallots':
        return tPaperBallot('phaseSettingHint');
      default:
        return t(`phaseOption.${option}Description`, { noun });
    }
  };

  const change = (option: PhaseOption, on: boolean) =>
    onChange(getOptionPatch(option, on, savedRules, reviewsConfig));

  return (
    <SettingsCard title={t('phaseOptionsTitle')} contentClassName="gap-4">
      <ToggleRow
        label={t('phaseInviteOnly')}
        description={t('phaseInviteOnlyDescription')}
        className="items-start py-0"
      >
        <Switch
          checked={isInviteOnly}
          disabled={disabled}
          onCheckedChange={onInviteOnlyChange}
        />
      </ToggleRow>
      {options.map((option) => (
        <ToggleRow
          key={option}
          label={getLabel(option)}
          description={getDescription(option)}
          className="items-start py-0"
        >
          <Switch
            checked={isOptionOn(rules, option, reviewsConfig)}
            disabled={disabled}
            onCheckedChange={(on) => {
              if (option === 'blindReview' && !on) {
                setIsConfirmingOpenReviews(true);
              } else {
                change(option, on);
              }
            }}
          />
        </ToggleRow>
      ))}
      <AlertDialog
        open={isConfirmingOpenReviews}
        onOpenChange={setIsConfirmingOpenReviews}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('phaseOption.blindReviewConfirmTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {tBuilder('openReviewsConfirmWarning')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tShared('Cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                change('blindReview', false);
                setIsConfirmingOpenReviews(false);
              }}
            >
              {t('phaseOption.blindReviewConfirmAction')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsCard>
  );
}

/** Read from the rules, not the phase kind: a legacy phase can both collect and review. */
function getPhaseOptions(
  rules: PhaseRules,
  {
    isPaperBallotsEnabled,
    hasLaterVote,
  }: { isPaperBallotsEnabled: boolean; hasLaterVote: boolean },
): PhaseOption[] {
  const phase = { rules };
  const options: PhaseOption[] = [];
  if (collectsProposals(phase)) {
    options.push('privateSubmissions', 'editAfterSubmitting');
  }
  if (isReviewPhase(phase)) {
    options.push('blindReview', 'revisionRequests');
  }
  // A phase that takes no votes prints the ballot of the next vote.
  if (isPaperBallotsEnabled && (isVotingPhase(phase) || hasLaterVote)) {
    options.push('paperBallots');
  }
  return options;
}

function isOptionOn(
  rules: PhaseRules,
  option: PhaseOption,
  reviewsConfig: ReviewsConfig,
): boolean {
  switch (option) {
    case 'privateSubmissions':
      return rules.proposals?.defaults?.hidden ?? false;
    case 'editAfterSubmitting':
      return canEditProposals({ rules });
    case 'blindReview':
      return !hasOpenReviews({ rules });
    case 'revisionRequests':
      return resolveReviewSettings(
        { config: reviewsConfig, phases: [{ phaseId: 'phase', rules }] },
        'phase',
      ).allowRevisions;
    case 'paperBallots':
      return allowsExternalBallots({ rules });
  }
}

/** A switch set back to its saved state restores the saved rule as it was stored, so it is not an edit. */
function getOptionPatch(
  option: PhaseOption,
  on: boolean,
  savedRules: PhaseRules,
  reviewsConfig: ReviewsConfig,
): PhaseRules {
  const isRestore = on === isOptionOn(savedRules, option, reviewsConfig);
  switch (option) {
    case 'privateSubmissions':
      return {
        proposals: {
          defaults: {
            hidden: isRestore
              ? savedRules.proposals?.defaults?.hidden
              : on || undefined,
          },
        },
      };
    case 'editAfterSubmitting':
      return {
        proposals: {
          edit: isRestore ? savedRules.proposals?.edit : on || undefined,
        },
      };
    case 'blindReview':
      return {
        reviews: {
          openReviews: isRestore
            ? savedRules.reviews?.openReviews
            : !on || undefined,
        },
      };
    case 'revisionRequests':
      return {
        reviews: {
          allowRevisions: isRestore ? savedRules.reviews?.allowRevisions : on,
        },
      };
    case 'paperBallots':
      return {
        voting: {
          externalBallots: isRestore
            ? savedRules.voting?.externalBallots
            : on || undefined,
        },
      };
  }
}
