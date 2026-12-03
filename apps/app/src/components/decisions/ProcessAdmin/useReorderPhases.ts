'use client';

import { trpc } from '@op/api/client';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';
import { useRef, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import type { StoredPhase } from './phaseReorderPlan';

export function useReorderPhases({
  slug,
  instanceId,
}: {
  slug: string;
  instanceId: string;
}) {
  const t = useTranslations('decisions.processAdmin');
  const utils = trpc.useUtils();
  const [optimistic, setOptimistic] = useState<StoredPhase[] | null>(null);
  const latest = useRef<object | null>(null);

  const mutation = trpc.decision.reorderPhases.useMutation({
    scope: { id: `process-admin-save:${slug}` },
    onSuccess: () => {
      toast.success(t('phaseReorder.saved'));
    },
    onError: (error) => {
      logger.error('Phase reorder failed', { error });
      toast.error(t('saveError'));
    },
    onSettled: async (_data, _error, variables) => {
      await utils.decision.getDecisionBySlug.invalidate({ slug }, undefined, {
        cancelRefetch: false,
      });
      // A later reorder queued in the same scope keeps its order showing.
      if (latest.current === variables) {
        setOptimistic(null);
      }
    },
  });

  const reorder = (phases: StoredPhase[]) => {
    const variables = {
      instanceId,
      phases: phases.map(({ id, startDate, endDate }) => ({
        phaseId: id,
        startDate,
        endDate,
      })),
    };
    latest.current = variables;
    setOptimistic(phases);
    mutation.mutate(variables);
  };

  return { optimistic, reorder };
}
