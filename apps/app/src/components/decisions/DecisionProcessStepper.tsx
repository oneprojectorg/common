'use client';

import { type ProcessPhase } from '@op/api/encoders';
import { type Phase, PhaseStepper } from '@op/sense/PhaseStepper';
import { useLocale } from 'next-intl';
import { useMemo } from 'react';

import { useTranslations } from '@/lib/i18n';

import { useDecisionTranslation } from './DecisionTranslationContext';
import { DevelopPlaceholderBadge } from './DevelopPlaceholderPhaseCard';
import {
  type DevelopPlaceholderState,
  getPhaseTimelineItems,
} from './developPlaceholder';
import { useAdvancePhase } from './useAdvancePhase';

export function DecisionProcessStepper({
  phases,
  currentStateId,
  instanceId,
  isAdmin,
  developPlaceholder,
  className = '',
}: {
  phases: ProcessPhase[];
  currentStateId: string;
  instanceId: string;
  isAdmin?: boolean;
  /** Omit when the process has no develop placeholder. */
  developPlaceholder?: DevelopPlaceholderState | null;
  className?: string;
}) {
  const locale = useLocale();
  const t = useTranslations('decisions');
  const translation = useDecisionTranslation();
  const translatedPhaseNames = useMemo(
    () =>
      translation
        ? new Map(translation.phases.map((p) => [p.id, p.name]))
        : null,
    [translation],
  );

  const {
    nextPhaseId,
    currentPhaseName,
    nextPhaseName,
    currentPhaseAdvancement,
    currentPhaseEndDate,
  } = useMemo(() => {
    const idx = phases.findIndex((p) => p.id === currentStateId);
    const currentPhase = idx >= 0 ? phases[idx] : undefined;
    const nextPhase = idx >= 0 ? phases[idx + 1] : undefined;
    return {
      nextPhaseId: nextPhase?.id,
      currentPhaseName: currentPhase
        ? (translatedPhaseNames?.get(currentPhase.id) ?? currentPhase.name)
        : '',
      nextPhaseName: nextPhase
        ? (translatedPhaseNames?.get(nextPhase.id) ?? nextPhase.name)
        : '',
      currentPhaseAdvancement: currentPhase?.advancementMethod,
      currentPhaseEndDate: currentPhase?.phase?.endDate,
    };
  }, [phases, currentStateId, translatedPhaseNames]);

  const { requestAdvance, advanceConfirm } = useAdvancePhase({
    instanceId,
    currentPhaseId: currentStateId,
    nextPhaseId,
    currentPhaseName,
    nextPhaseName,
    currentPhaseEndDate,
    developPlaceholder,
  });

  const transformedPhases: Phase[] = useMemo(
    () =>
      getPhaseTimelineItems({
        phases,
        getPhaseId: (phase) => phase.id,
        // A participant sees no trace of a skipped placeholder.
        developPlaceholder:
          isAdmin || developPlaceholder?.state !== 'skipped'
            ? (developPlaceholder ?? null)
            : null,
      }).map((item): Phase => {
        if (item.kind === 'developPlaceholder') {
          const step = {
            id: DEVELOP_PLACEHOLDER_STEP_ID,
            name: t('developPlaceholderName'),
          };
          // A participant sees only its name. It never takes a number, so the
          // real phases keep theirs after it is skipped and hidden.
          if (!isAdmin) {
            return { ...step, marker: {} };
          }
          return {
            ...step,
            marker: {
              badge: <DevelopPlaceholderBadge state={item.state} />,
              caption:
                item.state === 'skipped'
                  ? t('developPlaceholderSkippedHint')
                  : t('developPlaceholderDescription'),
              isMuted: item.state === 'skipped',
            },
          };
        }

        const { phase } = item;
        const isNextActionable = isAdmin && phase.id === nextPhaseId;
        return {
          id: phase.id,
          name: translatedPhaseNames?.get(phase.id) ?? phase.name,
          description: phase.description,
          startDate: phase.phase?.startDate,
          endDate: phase.phase?.endDate,
          interactive: isNextActionable,
          showOnHoverOnly: isNextActionable
            ? currentPhaseAdvancement !== 'manual'
            : undefined,
          ariaLabel: isNextActionable
            ? t('startPhaseAction', {
                phaseName: translatedPhaseNames?.get(phase.id) ?? phase.name,
              })
            : undefined,
        };
      }),
    [
      phases,
      translatedPhaseNames,
      isAdmin,
      nextPhaseId,
      currentPhaseAdvancement,
      developPlaceholder,
      t,
    ],
  );

  return (
    <>
      <PhaseStepper
        phases={transformedPhases}
        currentPhaseId={currentStateId}
        className={className}
        locale={locale}
        onTransition={isAdmin ? requestAdvance : undefined}
      />
      {advanceConfirm}
    </>
  );
}

const DEVELOP_PLACEHOLDER_STEP_ID = 'develop-placeholder';
