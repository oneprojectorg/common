'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import type { PhaseRules } from '@op/api/encoders';
import { allowsExternalBallots, resolvePhaseKind } from '@op/common/client';
import { Switch } from '@op/sense/Switch';

import { useTranslations } from '@/lib/i18n';

import { ToggleRow } from '@/components/layout/split/form/ToggleRow';

/**
 * The switch that lets admins print paper ballots in a phase. It renders
 * nothing while the flag is off, or on a phase that cannot print them.
 */
export const PaperBallotsPhaseSetting = ({
  rules,
  onVotingChange,
}: {
  rules: PhaseRules | undefined;
  /** Called with the voting rules of the phase, changed for the new state. */
  onVotingChange: (voting: NonNullable<PhaseRules['voting']>) => void;
}) => {
  const t = useTranslations('paperBallot');
  const isEnabled = useFeatureFlag('paper-ballots');
  const phase = { rules };

  if (!isEnabled || !canPrintPaperBallots(phase)) {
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

/** The pages of a review phase and a results phase have no print button. */
export function canPrintPaperBallots(phase: { rules?: PhaseRules }): boolean {
  const kind = resolvePhaseKind(phase);

  return kind !== 'review' && kind !== 'results';
}
