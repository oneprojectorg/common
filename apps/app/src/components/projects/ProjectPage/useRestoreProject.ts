import { trpc } from '@op/api/client';
import type { ProjectWithAccess } from '@op/api/encoders';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';

import { useTranslations } from '@/lib/i18n';

import { useRefreshProjectStatus } from './useRefreshProjectStatus';

/** Restores an archived project. The server picks the status it returns to. */
export const useRestoreProject = (
  project: Pick<ProjectWithAccess, 'id' | 'profileId'>,
) => {
  const t = useTranslations('projects.archive');
  const refresh = useRefreshProjectStatus(project);
  const restore = trpc.projects.restore.useMutation({
    onSuccess: () => {
      refresh();
      toast.success(t('restoredTitle'), {
        description: t('restoredDescription'),
      });
    },
    onError: (error) => {
      logger.error('Project restore failed', { error, projectId: project.id });
      toast.error(t('restoreError'));
    },
  });

  return {
    restore: () => {
      if (!restore.isPending) {
        restore.mutate({ projectId: project.id });
      }
    },
    isPending: restore.isPending,
  };
};
