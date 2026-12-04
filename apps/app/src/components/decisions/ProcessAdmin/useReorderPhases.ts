'use client';

import { trpc } from '@op/api/client';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';
import { useEffect, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import type { StoredPhase } from './phaseReorderPlan';

const SLOW_SAVE_MS = 400;

export function useReorderPhases({
  slug,
  instanceId,
}: {
  slug: string;
  /** Absent where the timeline cannot reorder. */
  instanceId: string | undefined;
}) {
  const t = useTranslations('decisions.processAdmin');
  const utils = trpc.useUtils();
  const [optimistic, setOptimistic] = useState<StoredPhase[] | null>(null);
  const isSaving = optimistic !== null;
  const [isSlow, setIsSlow] = useState(false);

  useEffect(() => {
    if (!isSaving) {
      setIsSlow(false);
      return;
    }
    const timer = setTimeout(() => setIsSlow(true), SLOW_SAVE_MS);
    return () => clearTimeout(timer);
  }, [isSaving]);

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
      await utils.decision.getDecisionBySlug.invalidate({ slug }, undefined, {
        cancelRefetch: false,
      });
      setOptimistic(null);
    },
  });

  const reorder = (phases: StoredPhase[]) => {
    if (instanceId === undefined) {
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
    mutation.mutate(variables);
  };

  return { optimistic, reorder, isSaving, isSlowSave: isSaving && isSlow };
}
