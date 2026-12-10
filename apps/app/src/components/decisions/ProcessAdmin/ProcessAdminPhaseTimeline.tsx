'use client';

import type { DecisionPhase, InstanceData } from '@op/api/encoders';
import { type ProcessNoun, isPhaseReady } from '@op/common/client';
import {
  PhaseCard,
  type PhaseCardState,
  ReadOnlyPhaseCard,
} from '@op/sense/PhaseCard';
import { prefersReducedMotion } from '@op/sense/hooks/use-reduced-motion';
import { cn } from '@op/sense/lib/utils';
import { useLocale } from 'next-intl';
import dynamic from 'next/dynamic';
import { type ReactNode, Suspense, useEffect } from 'react';

import { Link, useTranslations } from '@/lib/i18n';

import { useDecisionTranslation } from '../DecisionTranslationContext';
import {
  DevelopPlaceholderBadge,
  DevelopPlaceholderPhaseCard,
  getDevelopPlaceholderCaptionKey,
} from '../DevelopPlaceholderPhaseCard';
import {
  type DevelopPlaceholderState,
  getPhaseTimelineItems,
} from '../developPlaceholder';
import { useAdvancePhase } from '../useAdvancePhase';
import { DEVELOP_PLACEHOLDER_ID } from './adminPhaseKind';
import { isEveryPhaseStored } from './phaseReorderPlan';
import { usePhaseProposalForms } from './usePhaseProposalForms';
import { useReorderPhases } from './useReorderPhases';

const ProcessAdminPhaseReorder = dynamic(() =>
  import('./ProcessAdminPhaseReorder').then(
    (module) => module.ProcessAdminPhaseReorder,
  ),
);

export function ProcessAdminPhaseTimeline({
  slug,
  phases,
  currentStateId,
  hasStarted,
  processInstanceId,
  templates,
  developPlaceholder,
  developPlaceholderAction,
  isEditing = false,
  isDraft = false,
  canAdvance = false,
  canManage,
  reorder,
  highlightedId,
  onHighlightEnd,
}: {
  slug: string;
  phases: DecisionPhase[];
  processInstanceId: string;
  templates: Pick<InstanceData, 'rubricTemplate'>;
  /** Omit when the process has no develop placeholder. */
  developPlaceholder?: DevelopPlaceholderState | null;
  /** Shown at the end of the placeholder's editing card. Omit for none. */
  developPlaceholderAction?: ReactNode;
  currentStateId: string | null | undefined;
  /** Before the first phase starts, every phase shows as upcoming. */
  hasStarted: boolean;
  isEditing?: boolean;
  /** A draft's develop placeholder says when the step arrives instead of "Dates to come". */
  isDraft?: boolean;
  /** Puts Advance on the phase after the current one, outside editing. */
  canAdvance?: boolean;
  /** Flags phases that need setup and links each to its editor. */
  canManage: boolean;
  /** Lets the editing rail reorder phases; a draft has no started phases. */
  reorder?: { instanceId: string; isDraft: boolean };
  /** A phase's stored id, or `DEVELOP_PLACEHOLDER_ID`: that card washes teal once, as when just added. */
  highlightedId?: string | null;
  onHighlightEnd?: () => void;
}) {
  const highlight = (id: string | null | undefined, card: ReactNode) =>
    id != null && card != null ? (
      <NewPhaseHighlight isActive={id === highlightedId} onEnd={onHighlightEnd}>
        {card}
      </NewPhaseHighlight>
    ) : (
      card
    );
  const locale = useLocale();
  const t = useTranslations('decisions');
  const translation = useDecisionTranslation();
  const translatedNames = new Map(
    canManage
      ? undefined
      : translation?.phases.map((phase): [string, string] => [
          phase.id,
          phase.name,
        ]),
  );
  // Above the editing branch, so Done during a save keeps the moved order.
  const saving = useReorderPhases({ slug, instanceId: reorder?.instanceId });
  const shown = saving.optimistic ?? phases;
  const savedCurrentIndex = phases.findIndex(
    (phase) => phase.phaseId === currentStateId,
  );
  const proposalForms = usePhaseProposalForms({
    processInstanceId,
    phases: !canManage
      ? []
      : hasStarted && savedCurrentIndex >= 0
        ? phases.slice(savedCurrentIndex + 1)
        : phases,
  });
  const currentPhase =
    savedCurrentIndex >= 0 ? phases[savedCurrentIndex] : undefined;
  const nextPhase =
    savedCurrentIndex >= 0 ? phases[savedCurrentIndex + 1] : undefined;
  const isAdvanceShown = canAdvance && !isEditing && !saving.isSaving;
  const { requestAdvance, advanceConfirm } = useAdvancePhase({
    instanceId: processInstanceId,
    currentPhaseId: currentPhase?.phaseId ?? '',
    nextPhaseId: nextPhase?.phaseId,
    currentPhaseName: currentPhase?.name ?? '',
    nextPhaseName: nextPhase?.name ?? '',
    currentPhaseEndDate: currentPhase?.endDate ?? undefined,
    developPlaceholder,
  });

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
          canManage &&
          state === 'upcoming' &&
          !isPhaseReady({
            phase,
            decision: templates,
            proposalForm: proposalForms.get(phase.phaseId),
          }),
      };
    });
    const leadIndex = rows.findIndex((row) => row.needsSetup);

    return new Map(
      rows.map(({ phase, state, needsSetup }, index) => {
        const name = translatedNames.get(phase.phaseId) ?? phase.name ?? '';
        const hasEditLink =
          canManage && phase.slug !== null && (isEditing || needsSetup);
        const isAdvanceable =
          isAdvanceShown && !needsSetup && phase.phaseId === nextPhase?.phaseId;

        return [
          phase.phaseId,
          highlight(
            phase.id,
            <PhaseCard
              state={state}
              name={name}
              startDate={phase.startDate}
              endDate={phase.endDate}
              locale={locale}
              timeZone="UTC"
              isNowOpen={
                state === 'current' && phase.rules?.proposals?.submit === true
              }
              nowOpenLabel={t('phaseNowOpen')}
              isAdvanceable={isAdvanceable}
              advanceLabel={t('advanceAction')}
              onAdvance={isAdvanceable ? requestAdvance : undefined}
              href={
                state === 'current' ? `/decisions/${slug}/current` : undefined
              }
              editLink={
                hasEditLink ? (
                  <Link href={`/decisions/${slug}/phase/${phase.slug}`} />
                ) : undefined
              }
              needsSetup={needsSetup}
              isLead={index === leadIndex}
              setupLabel={t('processAdmin.setupAction')}
              setupAriaLabel={t('processAdmin.setupPhaseLabel', {
                phaseName: name,
              })}
              noDatesLabel={t('processAdmin.phaseDatesNotSet')}
            />,
          ),
        ];
      }),
    );
  };

  // A participant sees no trace of a skipped placeholder.
  const shownPlaceholder =
    canManage || !developPlaceholder?.isSkipped ? developPlaceholder : null;
  // The placeholder takes the editing treatment, like the phases around it.
  let developPlaceholderCard: ReactNode = null;
  if (!canManage && shownPlaceholder) {
    developPlaceholderCard = (
      <PhaseCard
        state="upcoming"
        name={t('developPlaceholderName', { noun: shownPlaceholder.noun })}
        caption={t('developPlaceholderDatesToCome')}
      />
    );
  } else if (isEditing && developPlaceholder) {
    developPlaceholderCard = (
      <DevelopPlaceholderEditingCard
        isSkipped={developPlaceholder.isSkipped}
        isDraft={isDraft}
        noun={developPlaceholder.noun}
        action={developPlaceholderAction}
      />
    );
  } else if (developPlaceholder) {
    developPlaceholderCard = (
      <DevelopPlaceholderPhaseCard
        isSkipped={developPlaceholder.isSkipped}
        isDraft={isDraft}
        noun={developPlaceholder.noun}
      />
    );
  }
  developPlaceholderCard = highlight(
    DEVELOP_PLACEHOLDER_ID,
    developPlaceholderCard,
  );

  const isReordering =
    isEditing && reorder && phases.length > 1 && isEveryPhaseStored(phases);
  const cards = getCards(shown);
  const staticList = (
    <ol className="flex flex-col gap-4" aria-busy={saving.isSaving}>
      {getPhaseTimelineItems({
        phases: shown,
        getPhaseId: (phase) => phase.phaseId,
        placeholder: shownPlaceholder
          ? {
              ...shownPlaceholder,
              beforePhaseId:
                saving.optimisticPlaceholderAnchor ??
                shownPlaceholder.beforePhaseId,
            }
          : null,
      }).map((item, index) =>
        item.kind === 'placeholder' ? (
          <li key="develop-placeholder">{developPlaceholderCard}</li>
        ) : (
          <li key={item.phase.id ?? `unstored-${index}`}>
            {cards.get(item.phase.phaseId)}
          </li>
        ),
      )}
    </ol>
  );
  const list = isReordering ? (
    <Suspense fallback={staticList}>
      <ProcessAdminPhaseReorder
        phases={phases}
        currentStateId={reorder.isDraft ? null : (currentStateId ?? null)}
        getCards={getCards}
        saving={saving}
        developPlaceholder={
          developPlaceholder
            ? {
                beforePhaseId: developPlaceholder.beforePhaseId,
                name: t('developPlaceholderName', {
                  noun: developPlaceholder.noun,
                }),
                card: developPlaceholderCard,
              }
            : undefined
        }
      />
    </Suspense>
  ) : (
    staticList
  );

  return (
    <>
      {list}
      {advanceConfirm}
      {reorder ? (
        <p role="status" className="sr-only">
          {saving.isSlowSave ? t('processAdmin.phaseReorder.saving') : ''}
        </p>
      ) : null}
    </>
  );
}

/**
 * Plays the fade once while active; `onEnd` lets the owner drop the highlight so
 * a remount doesn't replay it. Always rendered, so ending the fade keeps focus
 * and open dialogs inside the card.
 */
function NewPhaseHighlight({
  children,
  isActive,
  onEnd,
}: {
  children: ReactNode;
  isActive: boolean;
  onEnd?: () => void;
}) {
  useEffect(() => {
    // Reduced motion plays no animation, so no animationend arrives.
    if (isActive && prefersReducedMotion()) {
      onEnd?.();
    }
  }, [isActive, onEnd]);

  return (
    <div
      className={cn(
        'rounded-lg',
        isActive && 'animate-highlight-fade motion-reduce:animate-none',
      )}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) {
          onEnd?.();
        }
      }}
    >
      {children}
    </div>
  );
}

function DevelopPlaceholderEditingCard({
  isSkipped,
  isDraft,
  noun,
  action,
}: {
  isSkipped: boolean;
  isDraft: boolean;
  noun: ProcessNoun;
  action: ReactNode;
}) {
  const t = useTranslations('decisions');

  return (
    <ReadOnlyPhaseCard
      name={t('developPlaceholderName', { noun })}
      badge={<DevelopPlaceholderBadge isSkipped={isSkipped} />}
      caption={t(getDevelopPlaceholderCaptionKey({ isSkipped, isDraft }))}
      action={action}
    />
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
