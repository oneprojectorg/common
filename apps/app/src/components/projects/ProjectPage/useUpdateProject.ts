import { trpc } from '@op/api/client';
import type { ProjectWithAccess } from '@op/api/encoders';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';

import { useTranslations } from '@/lib/i18n';

/**
 * Saves project changes. On success the page shows the saved values at once;
 * the realtime channel of `projects.update` then refreshes `projects.get`. On
 * failure it shows a toast, and the caller keeps its edit state open.
 */
export const useUpdateProject = (project: ProjectWithAccess) => {
  const t = useTranslations('projects.edit');
  const utils = trpc.useUtils();

  return trpc.projects.update.useMutation({
    onSuccess: (updated) => {
      utils.projects.get.setData({ slug: project.slug }, (current) =>
        current ? { ...current, ...updated } : current,
      );
    },
    onError: (error) => {
      logger.error('Project update failed', { error, projectId: project.id });
      toast.error(t('saveFailed'));
    },
  });
};
