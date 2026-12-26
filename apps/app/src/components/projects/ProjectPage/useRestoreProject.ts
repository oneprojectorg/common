import { trpc } from '@op/api/client';
import type { ProjectWithAccess } from '@op/api/encoders';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';

import { useTranslations } from '@/lib/i18n';

import { getUpdateAuthors } from './projectPageSections';
import { useProjectUpdateAuthor } from './useProjectUpdateAuthor';
import { useRefreshProjectStatus } from './useRefreshProjectStatus';

/**
 * Restores an archived project, as the steward organization the person last
 * chose in "Post as". The server picks the status it returns to.
 */
export const useRestoreProject = (
  project: Pick<
    ProjectWithAccess,
    'id' | 'profileId' | 'stewards' | 'updateAuthorProfileIds'
  >,
) => {
  const t = useTranslations('projects.archive');
  const refresh = useRefreshProjectStatus(project);
  const { author } = useProjectUpdateAuthor({
    projectId: project.id,
    authors: getUpdateAuthors(project),
  });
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
        restore.mutate({ projectId: project.id, authorProfileId: author?.id });
      }
    },
    isPending: restore.isPending,
  };
};
