'use client';

import type { DecisionPhase, InstanceData } from '@op/api/encoders';
import { isPhaseReady } from '@op/common/client';
import { PhaseCard, type PhaseCardState } from '@op/sense/PhaseCard';
import { useLocale } from 'next-intl';
import type { ReactNode } from 'react';

import { Link, useTranslations } from '@/lib/i18n';

import { ProcessAdminPhaseReorder } from './ProcessAdminPhaseReorder';
import { getAdminPhaseKind } from './adminPhaseKind';
import { isEveryPhaseStored } from './phaseReorderPlan';

export function ProcessAdminPhaseTimeline({
  slug,
  phases,
  currentStateId,
  hasStarted,
  templates,
  isEditing = false,
  reorder,
}: {
  slug: string;
  phases: DecisionPhase[];
  templates: Pick<InstanceData, 'proposalTemplate' | 'rubricTemplate'>;
  currentStateId: string | null | undefined;
  /** Before the first phase starts, every phase shows as upcoming. */
  hasStarted: boolean;
  isEditing?: boolean;
  /** Lets the editing rail reorder phases; a draft has no started phases. */
  reorder?: { instanceId: string; isDraft: boolean };
}) {
  const locale = useLocale();
  const t = useTranslations('decisions');

  // A card's state depends on its position, and the rail shows unsaved orders.
  const getCards = (ordered: DecisionPhase[]): Map<string, ReactNode> => {
    const currentIndex = ordered.findIndex(
      (phase) => phase.phaseId === currentStateId,
    );
    const rows = ordered.map((phase, index) => {
      const state = getPhaseState({ index, currentIndex, hasStarted });
      return {
        phase,
        state,
        needsSetup:
          state === 'upcoming' && !isPhaseReady({ phase, decision: templates }),
      };
    });
    const leadIndex = rows.findIndex((row) => row.needsSetup);

    return new Map(
      rows.map(({ phase, state, needsSetup }, index) => {
        const name = phase.name ?? '';
        const hasEditLink = phase.slug !== null && (isEditing || needsSetup);

        return [
          phase.phaseId,
          <PhaseCard
            state={state}
            name={name}
            startDate={phase.startDate}
            endDate={phase.endDate}
            locale={locale}
            isNowOpen={
              state === 'current' && phase.rules?.proposals?.submit === true
            }
            nowOpenLabel={t('phaseNowOpen')}
            href={
              state === 'current' ? `/decisions/${slug}/current` : undefined
            }
            editLink={
              hasEditLink ? (
                <Link href={`/decisions/${slug}/manage/phase/${phase.slug}`} />
              ) : undefined
            }
            needsSetup={needsSetup}
            isLead={index === leadIndex}
            setupLabel={t('processAdmin.setupAction')}
            setupAriaLabel={t('processAdmin.setupPhaseLabel', {
              phaseName: name,
            })}
            blurb={t(`processAdmin.setupBlurb${getAdminPhaseKind(phase)}`)}
          />,
        ];
      }),
    );
  };

  if (isEditing && reorder && phases.length > 1 && isEveryPhaseStored(phases)) {
    return (
      <ProcessAdminPhaseReorder
        slug={slug}
        instanceId={reorder.instanceId}
        phases={phases}
        currentStateId={reorder.isDraft ? null : (currentStateId ?? null)}
        getCards={getCards}
      />
    );
  }

  const cards = getCards(phases);

  return (
    <ol className="flex flex-col gap-4">
      {phases.map((phase, index) => (
        <li key={phase.id ?? `unstored-${index}`}>
          {cards.get(phase.phaseId)}
        </li>
      ))}
    </ol>
  );
}

function getPhaseState({
  index,
  currentIndex,
  hasStarted,
}: {
  index: number;
  currentIndex: number;
  hasStarted: boolean;
}): PhaseCardState {
  if (!hasStarted || currentIndex < 0 || index > currentIndex) {
    return 'upcoming';
  }

  return index < currentIndex ? 'completed' : 'current';
}
