'use client';

import { type RouterOutput, trpc } from '@op/api/client';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';

import { useTranslations } from '@/lib/i18n';

import { getHttpStatus } from '../DevelopProposals/getHttpStatus';

const MAX_RETRIES = 3;

/**
 * Saves a change to the process instance, showing the saved process at once and toasting on failure.
 * `retryFailures` retries network and server errors, so only pass it for saves that are safe to send twice.
 */
export function useSaveInstance(
  slug: string,
  {
    onSaved,
    retryFailures = false,
  }: {
    onSaved?: (
      saved: RouterOutput['decision']['updateDecisionInstance'],
    ) => void;
    retryFailures?: boolean;
  } = {},
) {
  const t = useTranslations('decisions.processAdmin');
  const utils = trpc.useUtils();

  return trpc.decision.updateDecisionInstance.useMutation({
    // Saves to one process run in order, so an earlier save cannot land after a later one.
    scope: { id: `process-admin-save:${slug}` },
    // No status means the request never got an answer from the server.
    retry: (failureCount, error) => {
      const status = getHttpStatus(error);
      return (
        retryFailures &&
        failureCount < MAX_RETRIES &&
        (status === undefined || status >= 500)
      );
    },
    onSuccess: async (saved) => {
      onSaved?.(saved);
      // Publishing retires this slug and the caller leaves the page: writing or refetching it would flash the page in between.
      if (saved.didPublish) {
        return;
      }
      // The response carries no access, steward, owner or process.
      utils.decision.getDecisionBySlug.setData(
        { slug },
        (current) =>
          current && {
            ...current,
            ...saved,
            processInstance: {
              ...current.processInstance,
              ...saved.processInstance,
              access: current.processInstance.access,
            },
          },
      );
      // Restarts a fetch already in flight: it read before this save and would restore the old values.
      await utils.decision.getDecisionBySlug.invalidate({ slug });
    },
    onError: (error) => {
      logger.error('Process save failed', { error });
      toast.error(t('saveError'));
    },
  });
}
