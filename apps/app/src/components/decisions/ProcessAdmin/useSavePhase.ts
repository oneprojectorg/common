'use client';

import { trpc } from '@op/api/client';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';

import { useTranslations } from '@/lib/i18n';

/** Saves one phase, showing what the server stored at once and toasting the outcome. */
export function useSavePhase(slug: string) {
  const t = useTranslations('decisions.processAdmin');
  const utils = trpc.useUtils();

  return trpc.decision.updatePhase.useMutation({
    scope: { id: `process-admin-save:${slug}` },
    onSuccess: async (saved) => {
      utils.decision.getDecisionBySlug.setData({ slug }, (current) => {
        if (!current) {
          return current;
        }
        const { phases, instanceData } = current.processInstance;
        const phaseId = phases.find((phase) => phase.id === saved.id)?.phaseId;
        const stored = { ...saved.data, name: saved.name };
        // The blob types these two apart from the row, and nothing reads them from it here.
        const { selectionPipeline, proposalTemplate, ...storedInBlob } = stored;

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
                phase.phaseId === phaseId
                  ? { ...phase, ...storedInBlob }
                  : phase,
              ),
            },
          },
        };
      });
      toast.success(t('phaseSaved'));
      // Restarts a fetch already in flight: it read before this save and would restore the old name.
      await utils.decision.getDecisionBySlug.invalidate({ slug });
    },
    onError: (error) => {
      logger.error('Phase save failed', { error });
      toast.error(t('saveError'));
    },
  });
}
