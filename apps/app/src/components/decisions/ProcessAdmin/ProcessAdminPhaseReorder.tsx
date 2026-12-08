'use client';

import { getLockedPhaseIds } from '@op/common/client';
import { type Announcements, DragHandle, Sortable } from '@op/sense/Sortable';
import { toast } from '@op/sense/Toast';
import { cn } from '@op/sense/lib/utils';
import { Fragment, type ReactNode, useEffect, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ReorderDatesDialog } from './ProcessAdminReorderDatesDialog';
import { ReorderMissingPhaseDialog } from './ProcessAdminReorderMissingPhaseDialog';
import {
  type PendingReorder,
  type StoredPhase,
  getResultsPhaseId,
  getScheduleKey,
  planPhaseReorder,
} from './phaseReorderPlan';
import type { useReorderPhases } from './useReorderPhases';

export function ProcessAdminPhaseReorder({
  phases,
  currentStateId,
  getCards,
  saving: { optimistic, reorder, isSaving, hasCardLanded },
  fixedCard,
  lockedFromPhaseId,
}: {
  phases: StoredPhase[];
  /** Null on a draft, where no phase has started. */
  currentStateId: string | null;
  getCards: (ordered: StoredPhase[]) => Map<string, ReactNode>;
  saving: ReturnType<typeof useReorderPhases>;
  /** A card that is not a phase, shown in front of `beforePhaseId` when that phase is locked. */
  fixedCard?: { beforePhaseId: string; card: ReactNode };
  /** Locks this phase and every phase after it. Omit to lock only what has started. */
  lockedFromPhaseId?: string;
}) {
  const t = useTranslations('decisions.processAdmin.phaseReorder');
  const [pending, setPending] = useState<PendingReorder | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isCurrentPhaseMissing, setIsCurrentPhaseMissing] = useState(false);

  const stored = optimistic ?? phases;
  const isPlanStale =
    isConfirming &&
    pending?.scheduleKey !== getScheduleKey({ phases: stored, currentStateId });
  const isConfirmOpen = isConfirming && !isPlanStale;
  const shown = isConfirmOpen && pending ? pending.ordered : stored;
  const locked = new Set([
    ...getLockedPhaseIds({
      phases: stored,
      currentPhaseId: currentStateId,
      resultsPhaseId: getResultsPhaseId(stored),
    }),
    ...getPhaseIdsFrom({ phases: stored, phaseId: lockedFromPhaseId }),
  ]);
  const { leading, movable, trailing } = splitLocked({ phases: shown, locked });
  const cards = getCards(shown);
  const nameOf = (id: string | number) =>
    shown.find((phase) => phase.id === String(id))?.name || t('unnamedPhase');
  const positionOf = (id: string | number) =>
    shown.findIndex((phase) => phase.id === String(id)) + 1;
  const renderLockedRow = (phase: StoredPhase) => (
    <Fragment key={phase.id}>
      {phase.phaseId === fixedCard?.beforePhaseId ? (
        <li>{fixedCard.card}</li>
      ) : null}
      <li>{cards.get(phase.phaseId)}</li>
    </Fragment>
  );

  useEffect(() => {
    if (isPlanStale) {
      setIsConfirming(false);
      toast.info(t('planStale'));
    }
  }, [isPlanStale, t]);

  const handleChange = (reordered: StoredPhase[], moved: StoredPhase) => {
    const after = [...leading, ...reordered, ...trailing];
    const plan = planPhaseReorder({
      before: stored,
      after,
      currentStateId,
    });
    if (plan.kind === 'currentPhaseMissing') {
      setIsCurrentPhaseMissing(true);
      return;
    }
    if (plan.shifts.length === 0) {
      reorder(plan.reflowed);
      return;
    }
    const { reflowed, shifts, unchanged } = plan;
    setPending({
      moved,
      scheduleKey: getScheduleKey({ phases: stored, currentStateId }),
      ordered: after,
      reflowed,
      shifts,
      unchanged,
    });
    setIsConfirming(true);
  };

  const announcements: Announcements = {
    onDragStart: ({ active }) =>
      t('pickedUp', {
        name: nameOf(active.id),
        position: positionOf(active.id),
        total: shown.length,
      }),
    onDragOver: ({ active, over }) =>
      over
        ? t('movedOver', {
            name: nameOf(active.id),
            position: positionOf(over.id),
            total: shown.length,
          })
        : undefined,
    // A real move speaks for itself: a dialog, or the saved toast.
    onDragEnd: ({ active, over }) =>
      over === null || over.id === active.id
        ? t('cancelled', { name: nameOf(active.id) })
        : undefined,
    onDragCancel: ({ active }) => t('cancelled', { name: nameOf(active.id) }),
  };

  return (
    <>
      <ol
        aria-label={t('listLabel')}
        aria-busy={isSaving}
        className="flex flex-col gap-4 ps-6 md:ps-0"
      >
        {leading.map(renderLockedRow)}
        {movable.length > 1 ? (
          <li>
            <Sortable
              items={movable}
              onChange={handleChange}
              aria-label={t('movableLabel')}
              disabled={isSaving}
              accessibility={{
                announcements,
                screenReaderInstructions: {
                  draggable: isSaving
                    ? t('savingInstructions')
                    : t('instructions'),
                },
              }}
              className="gap-4"
            >
              {(phase, { dragHandleProps }) => (
                <div
                  className={cn(
                    'relative rounded-lg transition-colors motion-reduce:transition-none',
                    hasCardLanded ? 'bg-muted' : 'bg-background',
                  )}
                >
                  <DragHandle
                    {...dragHandleProps}
                    aria-label={t('handleLabel', {
                      name: phase.name || t('unnamedPhase'),
                    })}
                    className={cn(
                      'absolute -start-6 top-4',
                      isSaving && 'cursor-not-allowed',
                      hasCardLanded && 'opacity-50',
                    )}
                  />
                  {cards.get(phase.phaseId)}
                </div>
              )}
            </Sortable>
          </li>
        ) : (
          movable.map((phase) => (
            <li key={phase.id}>{cards.get(phase.phaseId)}</li>
          ))
        )}
        {trailing.map(renderLockedRow)}
      </ol>

      <ReorderDatesDialog
        isOpen={isConfirmOpen}
        pending={pending}
        onConfirm={() => {
          if (isConfirmOpen && pending) {
            reorder(pending.reflowed);
          }
          setIsConfirming(false);
        }}
        onCancel={() => setIsConfirming(false)}
      />

      <ReorderMissingPhaseDialog
        isOpen={isCurrentPhaseMissing}
        onDismiss={() => setIsCurrentPhaseMissing(false)}
      />
    </>
  );
}

function splitLocked({
  phases,
  locked,
}: {
  phases: StoredPhase[];
  locked: Set<string>;
}) {
  const movable = phases.filter((phase) => !locked.has(phase.phaseId));
  const first = movable[0];
  const leadingEnd = first ? phases.indexOf(first) : phases.length;

  return {
    leading: phases.slice(0, leadingEnd),
    movable,
    trailing: phases.slice(leadingEnd + movable.length),
  };
}

/** The ids of `phaseId` and of every phase after it; none when it is not given. */
function getPhaseIdsFrom({
  phases,
  phaseId,
}: {
  phases: StoredPhase[];
  phaseId?: string;
}): string[] {
  const start = phases.findIndex((phase) => phase.phaseId === phaseId);
  return start === -1 ? [] : phases.slice(start).map((phase) => phase.phaseId);
}
