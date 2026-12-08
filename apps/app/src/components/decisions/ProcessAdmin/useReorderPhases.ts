'use client';

import { trpc } from '@op/api/client';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';
import { useEffect, useRef, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import type { StoredPhase } from './phaseReorderPlan';

const SLOW_SAVE_MS = 400;
// The drag library slides a frozen copy of the dropped card into place for this long.
const DROP_SETTLE_MS = 250;

interface PlaceholderMove {
  instanceId: string;
  developPlaceholder: { beforePhaseId: string };
}

export function useReorderPhases({
  slug,
  instanceId,
}: {
  slug: string;
  /** Absent where the timeline cannot reorder. */
  instanceId?: string;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tDecisions = useTranslations('decisions');
  const utils = trpc.useUtils();
  const [optimistic, setOptimistic] = useState<StoredPhase[] | null>(null);
  const [optimisticPlaceholderAnchor, setOptimisticPlaceholderAnchor] =
    useState<string | null>(null);
  const isSaving = optimistic !== null || optimisticPlaceholderAnchor !== null;
  const isSlowSave = useHasLasted(isSaving, SLOW_SAVE_MS);
  const hasCardLanded = useHasLasted(isSaving, DROP_SETTLE_MS);
  const placeholderMovesByReorder = useRef(
    new WeakMap<object, PlaceholderMove>(),
  );

  const mutation = trpc.decision.reorderPhases.useMutation({
    scope: { id: `process-admin-save:${slug}` },
    // Hook options still run after unmount and mutate() callbacks do not, so
    // the anchor saves even when the admin opens a phase mid-save.
    onSuccess: (_data, variables) => {
      const placeholderVariables =
        placeholderMovesByReorder.current.get(variables);
      if (!placeholderVariables) {
        return;
      }
      placeholderMutation.mutate(placeholderVariables, {
        onSuccess: showSaved,
        onError: () =>
          toast.error(
            t('phaseReorder.placeholderNotSaved', {
              name: tDecisions('developPlaceholderName'),
            }),
          ),
      });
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

  const placeholderMutation = trpc.decision.updateDecisionInstance.useMutation({
    scope: { id: `process-admin-save:${slug}` },
    onError: (error) => {
      logger.error('Develop placeholder move failed', { error });
    },
    // On failure the rail falls back to the stored anchor.
    onSettled: async () => {
      await utils.decision.getDecisionBySlug.invalidate({ slug });
      setOptimisticPlaceholderAnchor(null);
    },
  });

  const showSaved = () => toast.success(t('phaseReorder.saved'));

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
    const placeholderVariables: PlaceholderMove | null =
      developPlaceholderBeforePhaseId === null
        ? null
        : {
            instanceId,
            developPlaceholder: {
              beforePhaseId: developPlaceholderBeforePhaseId,
            },
          };
    if (placeholderVariables) {
      setOptimisticPlaceholderAnchor(
        placeholderVariables.developPlaceholder.beforePhaseId,
      );
    }
    if (phases === null) {
      if (placeholderVariables) {
        placeholderMutation.mutate(placeholderVariables, {
          onSuccess: showSaved,
          onError: () => toast.error(t('saveError')),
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
    if (!placeholderVariables) {
      mutation.mutate(variables, { onSuccess: showSaved });
      return;
    }
    placeholderMovesByReorder.current.set(variables, placeholderVariables);
    mutation.mutate(variables, {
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
