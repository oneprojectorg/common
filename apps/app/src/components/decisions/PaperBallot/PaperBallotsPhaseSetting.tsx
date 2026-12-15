'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import type { PhaseRules } from '@op/api/encoders';
import { allowsExternalBallots, isVotingPhase } from '@op/common/client';
import { Switch } from '@op/sense/Switch';

import { useTranslations } from '@/lib/i18n';

import { ToggleRow } from '@/components/layout/split/form/ToggleRow';

/**
 * The switch that lets admins print paper ballots in a phase. It renders
 * nothing while the flag is off, or when neither the phase nor a later one
 * takes votes.
 */
export const PaperBallotsPhaseSetting = ({
  rules,
  hasLaterVote,
  onVotingChange,
}: {
  rules: PhaseRules | undefined;
  /** A phase after this one takes votes. */
  hasLaterVote: boolean;
  /** Called with the voting rules of the phase, changed for the new state. */
  onVotingChange: (voting: NonNullable<PhaseRules['voting']>) => void;
}) => {
  const t = useTranslations('paperBallot');
  const isEnabled = useFeatureFlag('paper-ballots');
  const phase = { rules };

  if (!isEnabled || !(isVotingPhase(phase) || hasLaterVote)) {
    return null;
  }

  return (
    <ToggleRow
      label={t('phaseSettingLabel')}
      description={t('phaseSettingHint')}
    >
      <Switch
        checked={allowsExternalBallots(phase)}
        onCheckedChange={(isOn) =>
          onVotingChange({
            ...rules?.voting,
            // Off removes the rule, as the phase options in manage do.
            externalBallots: isOn || undefined,
          })
        }
      />
    </ToggleRow>
  );
};
