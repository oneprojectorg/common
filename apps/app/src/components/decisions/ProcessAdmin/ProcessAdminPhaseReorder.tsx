'use client';

import type { PhaseReorderBlock } from '@op/common/client';
import { type Announcements, DragHandle, Sortable } from '@op/sense/Sortable';
import { toast } from '@op/sense/Toast';
import { type ReactNode, useEffect, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ReorderBlockedDialog } from './ProcessAdminReorderBlockedDialog';
import { ReorderDatesDialog } from './ProcessAdminReorderDatesDialog';
import {
  type PendingReorder,
  type StoredPhase,
  getLockedPhaseIds,
  getScheduleKey,
  planPhaseReorder,
} from './phaseReorderPlan';
import { useReorderPhases } from './useReorderPhases';

export function ProcessAdminPhaseReorder({
  slug,
  instanceId,
  phases,
  currentStateId,
  renderCards,
}: {
  slug: string;
  instanceId: string;
  phases: StoredPhase[];
  /** Null on a draft, where no phase has started. */
  currentStateId: string | null;
  renderCards: (ordered: StoredPhase[]) => ReactNode[];
}) {
  const t = useTranslations('decisions.processAdmin.phaseReorder');
  const { optimistic, reorder } = useReorderPhases({ slug, instanceId });
  const [pending, setPending] = useState<PendingReorder | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const [blocked, setBlocked] = useState<PhaseReorderBlock | null>(null);

  const stored = optimistic ?? phases;
  const isPlanStale =
    isConfirming &&
    pending?.scheduleKey !== getScheduleKey({ phases: stored, currentStateId });
  const isConfirmOpen = isConfirming && !isPlanStale;
  const shown = isConfirmOpen && pending ? pending.ordered : stored;
  const locked = getLockedPhaseIds({ phases: stored, currentStateId });
  const { leading, movable, trailing } = splitLocked({ phases: shown, locked });
  const cards = renderCards(shown);
  const cardOf = (phase: StoredPhase) => cards[shown.indexOf(phase)];
  const nameOf = (id: string | number) =>
    shown.find((phase) => phase.id === String(id))?.name || t('unnamedPhase');
  const positionOf = (id: string | number) =>
    shown.findIndex((phase) => phase.id === String(id)) + 1;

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
      moved,
      currentStateId,
    });
    if (plan.kind === 'blocked') {
      setBlocked(plan.block);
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
        className="flex flex-col gap-4 ps-6 md:ps-0"
      >
        {leading.map((phase) => (
          <li key={phase.id}>{cardOf(phase)}</li>
        ))}
        {movable.length > 0 ? (
          <li>
            <Sortable
              items={movable}
              onChange={handleChange}
              aria-label={t('movableLabel')}
              accessibility={{
                announcements,
                screenReaderInstructions: { draggable: t('instructions') },
              }}
              className="gap-4"
            >
              {(phase, { dragHandleProps }) => (
                <div className="relative rounded-lg bg-background">
                  <DragHandle
                    {...dragHandleProps}
                    aria-label={t('handleLabel', {
                      name: phase.name || t('unnamedPhase'),
                    })}
                    className="absolute -start-6 top-4"
                  />
                  {cardOf(phase)}
                </div>
              )}
            </Sortable>
          </li>
        ) : null}
        {trailing.map((phase) => (
          <li key={phase.id}>{cardOf(phase)}</li>
        ))}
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

      <ReorderBlockedDialog
        block={blocked}
        nameOf={nameOf}
        onDismiss={() => setBlocked(null)}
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
  const isLocked = (phase: StoredPhase) => locked.has(phase.id);
  const leadingEnd = phases.findIndex((phase) => !isLocked(phase));
  if (leadingEnd === -1) {
    return { leading: phases, movable: [], trailing: [] };
  }
  const trailingStart =
    phases.length -
    [...phases].reverse().findIndex((phase) => !isLocked(phase));

  return {
    leading: phases.slice(0, leadingEnd),
    movable: phases.slice(leadingEnd, trailingStart),
    trailing: phases.slice(trailingStart),
  };
}
