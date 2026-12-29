'use client';

import { trpc } from '@op/api/client';
import type { UpdatedPhase } from '@op/api/encoders';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';

import { useTranslations } from '@/lib/i18n';

/** Every save of a decision's phases shares one queue, so each response reaches the cache in click order. */
export const getPhaseSaveScope = (slug: string) => `process-admin-save:${slug}`;

/** Saves one phase, showing what the server stored at once and toasting the outcome. */
export function useSavePhase(slug: string) {
  const t = useTranslations('decisions.processAdmin');
  const storeSavedPhase = useStoreSavedPhase(slug);

  return trpc.decision.updatePhase.useMutation({
    scope: { id: getPhaseSaveScope(slug) },
    onSuccess: async (saved) => {
      const refetch = storeSavedPhase(saved);
      toast.success(t('phaseSaved'));
      await refetch;
    },
    onError: (error) => {
      logger.error('Phase save failed', { error });
      toast.error(t('saveError'));
    },
  });
}

/** Writes what a phase save stored into the cached decision. The promise settles once the decision is read again. */
export function useStoreSavedPhase(slug: string) {
  const utils = trpc.useUtils();

  return (saved: UpdatedPhase): Promise<void> => {
    utils.decision.getDecisionBySlug.setData({ slug }, (current) => {
      if (!current) {
        return current;
      }
      const { phases, instanceData } = current.processInstance;
      const phaseId = phases.find((phase) => phase.id === saved.id)?.phaseId;
      const stored = {
        ...saved.data,
        name: saved.name,
        formSchemas: saved.formSchemas,
      };
      // The blob types the pipeline apart from the row, and nothing here reads it from the blob.
      const { selectionPipeline, ...storedInBlob } = stored;

      return {
        ...current,
        processInstance: {
          ...current.processInstance,
          phases: phases.map((phase) =>
            phase.id === saved.id ? { ...phase, ...stored } : phase,
          ),
          instanceData: {
            ...instanceData,
            phases: instanceData.phases?.map((phase) =>
              phase.phaseId === phaseId ? { ...phase, ...storedInBlob } : phase,
            ),
          },
        },
      };
    });
    // Restarts a fetch already in flight: it read before this save and would restore the old values.
    return utils.decision.getDecisionBySlug.invalidate({ slug });
  };
}
