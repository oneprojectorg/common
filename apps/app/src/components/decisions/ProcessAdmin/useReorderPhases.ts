'use client';

import { trpc } from '@op/api/client';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';
import { useEffect, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import type { StoredPhase } from './phaseReorderPlan';
import { useSaveInstance } from './useSaveInstance';

const SLOW_SAVE_MS = 400;
// The drag library slides a frozen copy of the dropped card into place for this long.
const DROP_SETTLE_MS = 250;

export function useReorderPhases({
  slug,
  instanceId,
}: {
  slug: string;
  /** Absent where the timeline cannot reorder. */
  instanceId?: string;
}) {
  const t = useTranslations('decisions.processAdmin');
  const utils = trpc.useUtils();
  const [optimistic, setOptimistic] = useState<StoredPhase[] | null>(null);
  const [optimisticPlaceholderAnchor, setOptimisticPlaceholderAnchor] =
    useState<string | null>(null);
  const saveInstance = useSaveInstance(slug);
  const isSaving = optimistic !== null || optimisticPlaceholderAnchor !== null;
  const isSlowSave = useHasLasted(isSaving, SLOW_SAVE_MS);
  const hasCardLanded = useHasLasted(isSaving, DROP_SETTLE_MS);

  const mutation = trpc.decision.reorderPhases.useMutation({
    scope: { id: `process-admin-save:${slug}` },
    onSuccess: () => {
      toast.success(t('phaseReorder.saved'));
    },
    onError: (error) => {
      logger.error('Phase reorder failed', { error });
      toast.error(t('saveError'));
    },
    // Clears once the refetch lands, so the rail never flashes the old order.
    onSettled: async () => {
      await utils.decision.getDecisionBySlug.invalidate({ slug });
      setOptimistic(null);
    },
  });

  const moveDevelopPlaceholder = ({
    instanceId,
    beforePhaseId,
    isOnlyChange,
  }: {
    instanceId: string;
    beforePhaseId: string;
    isOnlyChange: boolean;
  }) => {
    saveInstance.mutate(
      { instanceId, developPlaceholder: { beforePhaseId } },
      {
        onSuccess: () => {
          if (isOnlyChange) {
            toast.success(t('phaseReorder.saved'));
          }
        },
        onSettled: () => setOptimisticPlaceholderAnchor(null),
      },
    );
  };

  /**
   * Saves the phase order, then the develop placeholder's new anchor. The
   * anchor is a phase id, so either save failing alone leaves valid data.
   */
  const reorder = ({
    phases,
    developPlaceholderBeforePhaseId,
  }: {
    /** Null when the order of the phases did not change. */
    phases: StoredPhase[] | null;
    /** Null when the placeholder keeps its anchor. */
    developPlaceholderBeforePhaseId: string | null;
  }) => {
    if (instanceId === undefined) {
      return;
    }
    if (developPlaceholderBeforePhaseId !== null) {
      setOptimisticPlaceholderAnchor(developPlaceholderBeforePhaseId);
    }
    if (phases === null) {
      if (developPlaceholderBeforePhaseId !== null) {
        moveDevelopPlaceholder({
          instanceId,
          beforePhaseId: developPlaceholderBeforePhaseId,
          isOnlyChange: true,
        });
      }
      return;
    }
    const variables = {
      instanceId,
      phases: phases.map(({ id, startDate, endDate }) => ({
        phaseId: id,
        startDate,
        endDate,
      })),
    };
    setOptimistic(phases);
    if (developPlaceholderBeforePhaseId === null) {
      mutation.mutate(variables);
      return;
    }
    mutation.mutate(variables, {
      onSuccess: () =>
        moveDevelopPlaceholder({
          instanceId,
          beforePhaseId: developPlaceholderBeforePhaseId,
          isOnlyChange: false,
        }),
      onError: () => setOptimisticPlaceholderAnchor(null),
    });
  };

  return {
    optimistic,
    optimisticPlaceholderAnchor,
    reorder,
    isSaving,
    isSlowSave,
    hasCardLanded,
  };
}

function useHasLasted(isActive: boolean, ms: number) {
  const [hasLasted, setHasLasted] = useState(false);

  useEffect(() => {
    if (!isActive) {
      setHasLasted(false);
      return;
    }
    const timer = setTimeout(() => setHasLasted(true), ms);
    return () => clearTimeout(timer);
  }, [isActive, ms]);

  return isActive && hasLasted;
}
