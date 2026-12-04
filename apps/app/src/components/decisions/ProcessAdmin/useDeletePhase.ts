'use client';

import { trpc } from '@op/api/client';
import {
  CURRENT_PHASE_MISSING,
  CURRENT_PHASE_UNDELETABLE,
  STARTED_PHASES_LOCKED,
} from '@op/common/client';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';

import { useTranslations } from '@/lib/i18n';

const STARTED_PHASE_ERRORS = new Set([
  STARTED_PHASES_LOCKED,
  CURRENT_PHASE_UNDELETABLE,
  CURRENT_PHASE_MISSING,
]);

export function useDeletePhase({
  slug,
  onDeleted,
}: {
  slug: string;
  onDeleted: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const utils = trpc.useUtils();

  return trpc.decision.deletePhase.useMutation({
    scope: { id: `process-admin-save:${slug}` },
    onSuccess: () => {
      toast.success(t('phaseDeleted'));
      onDeleted();
      void utils.decision.getDecisionBySlug.invalidate({ slug }, undefined, {
        cancelRefetch: false,
      });
    },
    onError: (error) => {
      logger.error('Phase delete failed', { error });
      void utils.decision.getDecisionBySlug.invalidate({ slug });
      toast.error(
        STARTED_PHASE_ERRORS.has(error.message)
          ? t('deletePhaseBlockedStarted')
          : t('deletePhaseError'),
      );
    },
  });
}
