'use client';

import { getLockedPhaseIds } from '@op/common/client';
import { type Announcements, DragHandle, Sortable } from '@op/sense/Sortable';
import { toast } from '@op/sense/Toast';
import { cn } from '@op/sense/lib/utils';
import { type ReactNode, useEffect, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ReorderDatesDialog } from './ProcessAdminReorderDatesDialog';
import { ReorderMissingPhaseDialog } from './ProcessAdminReorderMissingPhaseDialog';
import {
  type PendingReorder,
  type StoredPhase,
  getDevelopPlaceholderAnchor,
  getOpeningSubmissionsPhaseId,
  getResultsPhaseId,
  getScheduleKey,
  planPhaseReorder,
} from './phaseReorderPlan';
import type { useReorderPhases } from './useReorderPhases';

const DEVELOP_PLACEHOLDER_ROW_ID = 'develop-placeholder';

interface DevelopPlaceholderRow {
  id: typeof DEVELOP_PLACEHOLDER_ROW_ID;
}

type ReorderRow = StoredPhase | DevelopPlaceholderRow;

const developPlaceholderRow: DevelopPlaceholderRow = {
  id: DEVELOP_PLACEHOLDER_ROW_ID,
};

export function ProcessAdminPhaseReorder({
  phases,
  currentStateId,
  getCards,
  saving: {
    optimistic,
    optimisticPlaceholderAnchor,
    reorder,
    isSaving,
    hasCardLanded,
  },
  developPlaceholder,
}: {
  phases: StoredPhase[];
  /** Null on a draft, where no phase has started. */
  currentStateId: string | null;
  getCards: (ordered: StoredPhase[]) => Map<string, ReactNode>;
  saving: ReturnType<typeof useReorderPhases>;
  /** Moves with the phases while it sits among the movable ones, and is fixed in front of `beforePhaseId` otherwise. Omit when the process has none. */
  developPlaceholder?: { beforePhaseId: string; name: string; card: ReactNode };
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
  const storedAnchor =
    optimisticPlaceholderAnchor ?? developPlaceholder?.beforePhaseId;
  const pendingAnchor = isConfirmOpen
    ? pending?.developPlaceholderBeforePhaseId
    : null;
  const anchor = pendingAnchor ?? storedAnchor;
  const locked = getLockedPhaseIds({
    phases: stored,
    currentPhaseId: currentStateId,
    resultsPhaseId: getResultsPhaseId(stored),
  });
  const submissionsPhaseId = getOpeningSubmissionsPhaseId(stored);
  if (submissionsPhaseId !== null) {
    locked.add(submissionsPhaseId);
  }
  const { leading, movable, trailing } = splitLocked({ phases: shown, locked });
  const trailingPhaseId = trailing[0]?.phaseId ?? null;
  const movableRows: ReorderRow[] = [...movable];
  const placeholderSlot = developPlaceholder
    ? getPlaceholderSlot({ anchor, movable, trailingPhaseId })
    : null;
  if (placeholderSlot !== null) {
    movableRows.splice(placeholderSlot, 0, developPlaceholderRow);
  }
  // Out of the movable rows, the placeholder stays in front of its anchor.
  const fixedAnchor = placeholderSlot === null ? anchor : undefined;
  const leadingRows = withFixedPlaceholder({
    phases: leading,
    anchor: fixedAnchor,
  });
  const trailingRows = withFixedPlaceholder({
    phases: trailing,
    anchor: fixedAnchor,
  });
  const rows = [...leadingRows, ...movableRows, ...trailingRows];
  const cards = getCards(shown);
  const nameOf = (id: string | number) => {
    const row = rows.find((candidate) => candidate.id === String(id));
    if (row && isDevelopPlaceholderRow(row)) {
      return developPlaceholder?.name ?? t('unnamedPhase');
    }
    return row?.name || t('unnamedPhase');
  };
  const positionOf = (id: string | number) =>
    rows.findIndex((row) => row.id === String(id)) + 1;
  const renderRow = (row: ReorderRow) =>
    isDevelopPlaceholderRow(row) ? (
      <li key={row.id}>{developPlaceholder?.card}</li>
    ) : (
      <li key={row.id}>{cards.get(row.phaseId)}</li>
    );

  useEffect(() => {
    if (isPlanStale) {
      setIsConfirming(false);
      toast.info(t('planStale'));
    }
  }, [isPlanStale, t]);

  const resolveDrop = (reordered: ReorderRow[]) => {
    const reorderedPhases = reordered.filter(isStoredPhase);
    const after = [...leading, ...reorderedPhases, ...trailing];
    const placeholderIndex = reordered.findIndex(isDevelopPlaceholderRow);
    const nextAnchor =
      placeholderIndex === -1
        ? null
        : getDevelopPlaceholderAnchor({
            phasesAbove: reordered
              .slice(0, placeholderIndex)
              .filter(isStoredPhase).length,
            movable: reorderedPhases,
            hasLeading: leading.length > 0,
            trailingPhaseId,
          });
    const developPlaceholderBeforePhaseId =
      nextAnchor !== null && nextAnchor !== storedAnchor ? nextAnchor : null;
    const isOrderChanged = after.some(
      (phase, index) => phase.id !== stored[index]?.id,
    );

    return {
      after,
      developPlaceholderBeforePhaseId,
      isOrderChanged,
      isNoOp: !isOrderChanged && developPlaceholderBeforePhaseId === null,
    };
  };
  // Clamping can send every drop back to where it started; then no handle can do anything.
  const canMove = movableRows.some((_, from) =>
    movableRows.some(
      (__, to) =>
        from !== to && !resolveDrop(moveRow(movableRows, from, to)).isNoOp,
    ),
  );

  const handleChange = (reordered: ReorderRow[], moved: ReorderRow) => {
    const { after, developPlaceholderBeforePhaseId, isOrderChanged } =
      resolveDrop(reordered);

    // Moving the placeholder leaves the phases, and their dates, as they are.
    if (!isOrderChanged || isDevelopPlaceholderRow(moved)) {
      if (developPlaceholderBeforePhaseId !== null) {
        reorder({ phases: null, developPlaceholderBeforePhaseId });
      }
      return;
    }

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
      reorder({ phases: plan.reflowed, developPlaceholderBeforePhaseId });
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
      ...(developPlaceholderBeforePhaseId !== null && {
        developPlaceholderBeforePhaseId,
      }),
    });
    setIsConfirming(true);
  };

  const announcements: Announcements = {
    onDragStart: ({ active }) =>
      t('pickedUp', {
        name: nameOf(active.id),
        position: positionOf(active.id),
        total: rows.length,
      }),
    onDragOver: ({ active, over }) =>
      over
        ? t('movedOver', {
            name: nameOf(active.id),
            position: positionOf(over.id),
            total: rows.length,
          })
        : undefined,
    // A real move speaks for itself: a dialog, or the saved toast.
    onDragEnd: ({ active, over }) => {
      if (over === null || over.id === active.id) {
        return t('cancelled', { name: nameOf(active.id) });
      }
      const from = movableRows.findIndex((row) => row.id === String(active.id));
      const to = movableRows.findIndex((row) => row.id === String(over.id));
      if (from === -1 || to === -1) {
        return undefined;
      }
      return resolveDrop(moveRow(movableRows, from, to)).isNoOp
        ? t('cannotMove', { name: nameOf(active.id) })
        : undefined;
    },
    onDragCancel: ({ active }) => t('cancelled', { name: nameOf(active.id) }),
  };

  return (
    <>
      <ol
        aria-label={t('listLabel')}
        aria-busy={isSaving}
        className="flex flex-col gap-4 ps-6 md:ps-0"
      >
        {leadingRows.map(renderRow)}
        {movableRows.length > 1 && canMove ? (
          <li>
            <Sortable
              items={movableRows}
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
              {(row, { dragHandleProps, isDragging }) => (
                <div
                  className={cn(
                    'group/phase-row relative rounded-lg transition-colors motion-reduce:transition-none',
                    hasCardLanded ? 'bg-muted' : 'bg-background',
                  )}
                >
                  {/* Shown on hover or focus; always on touch screens, which have no hover. */}
                  <DragHandle
                    {...dragHandleProps}
                    aria-label={t('handleLabel', { name: nameOf(row.id) })}
                    className={cn(
                      'absolute -start-6 top-4 transition-opacity group-focus-within/phase-row:opacity-100 group-hover/phase-row:opacity-100 motion-reduce:transition-none pointer-coarse:opacity-100',
                      isDragging ? 'opacity-100' : 'opacity-0',
                      isSaving && 'cursor-not-allowed',
                      hasCardLanded &&
                        'group-focus-within/phase-row:opacity-50 group-hover/phase-row:opacity-50 pointer-coarse:opacity-50',
                    )}
                  />
                  {isDevelopPlaceholderRow(row)
                    ? developPlaceholder?.card
                    : cards.get(row.phaseId)}
                </div>
              )}
            </Sortable>
          </li>
        ) : (
          movableRows.map(renderRow)
        )}
        {trailingRows.map(renderRow)}
      </ol>

      <ReorderDatesDialog
        isOpen={isConfirmOpen}
        pending={pending}
        onConfirm={() => {
          if (isConfirmOpen && pending) {
            reorder({
              phases: pending.reflowed,
              developPlaceholderBeforePhaseId:
                pending.developPlaceholderBeforePhaseId ?? null,
            });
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

/**
 * Where the placeholder sits among the movable phases: in front of its anchor,
 * or after them when its anchor is the locked phase below them. Null when it
 * cannot move, as in front of a phase that has started.
 */
function getPlaceholderSlot({
  anchor,
  movable,
  trailingPhaseId,
}: {
  anchor?: string;
  movable: StoredPhase[];
  trailingPhaseId: string | null;
}): number | null {
  const index = movable.findIndex((phase) => phase.phaseId === anchor);
  if (index !== -1) {
    return index;
  }

  return movable.length > 0 && anchor === trailingPhaseId
    ? movable.length
    : null;
}

function withFixedPlaceholder({
  phases,
  anchor,
}: {
  phases: StoredPhase[];
  anchor?: string;
}): ReorderRow[] {
  return phases.flatMap((phase): ReorderRow[] =>
    phase.phaseId === anchor ? [developPlaceholderRow, phase] : [phase],
  );
}

function moveRow(rows: ReorderRow[], from: number, to: number): ReorderRow[] {
  const moved = [...rows];
  const [row] = moved.splice(from, 1);
  if (row) {
    moved.splice(to, 0, row);
  }
  return moved;
}

function isDevelopPlaceholderRow(
  row: ReorderRow,
): row is DevelopPlaceholderRow {
  return row.id === DEVELOP_PLACEHOLDER_ROW_ID;
}

function isStoredPhase(row: ReorderRow): row is StoredPhase {
  return !isDevelopPlaceholderRow(row);
}
