'use client';

import { trpc } from '@op/api/client';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';

import { useTranslations } from '@/lib/i18n';

/** Lives in the rail, which stays mounted, so closing and reopening Edit cannot pick again before the add lands. */
export function useCreatePhase(slug: string) {
  const t = useTranslations('decisions.processAdmin');
  const utils = trpc.useUtils();

  return trpc.decision.createPhase.useMutation({
    scope: { id: `process-admin-save:${slug}` },
    onSuccess: async () => {
      toast.success(t('phaseAdded'));
      await utils.decision.getDecisionBySlug.invalidate({ slug }, undefined, {
        cancelRefetch: false,
      });
    },
    onError: (error) => {
      logger.error('Phase create failed', { error });
      toast.error(t('saveError'));
    },
  });
}
