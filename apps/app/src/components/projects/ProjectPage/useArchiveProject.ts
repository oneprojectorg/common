import { trpc } from '@op/api/client';
import type { ProjectWithAccess } from '@op/api/encoders';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';

import { useTranslations } from '@/lib/i18n';

import { useRefreshProjectStatus } from './useRefreshProjectStatus';

/**
 * Archives the project in two calls: it posts the reason as an update, as the
 * steward organization the person chose, then sets the status
 * `archived` with that update's id. When the second call fails, a toast offers
 * to retry it with the same update.
 */
export const useArchiveProject = (
  project: Pick<ProjectWithAccess, 'id' | 'profileId'>,
) => {
  const t = useTranslations('projects.archive');
  const tRoot = useTranslations();
  const refresh = useRefreshProjectStatus(project);
  const createPost = trpc.posts.createPost.useMutation();
  const setStatus = trpc.projects.setStatus.useMutation();

  const archiveWithPost = (postId: string) =>
    setStatus.mutate(
      { projectId: project.id, status: 'archived', postId },
      {
        onSuccess: () => {
          refresh();
          toast.success(t('archivedTitle'), {
            description: t('archivedDescription'),
          });
        },
        onError: (error) => {
          logger.error('Project archive failed', {
            error,
            projectId: project.id,
          });
          refresh();
          toast.error(t('statusError'), {
            action: {
              label: tRoot('Try again'),
              onClick: () => archiveWithPost(postId),
            },
          });
        },
      },
    );

  /** Posts the reason. `onPosted` runs once the reason is on the project. */
  const archive = ({
    note,
    authorProfileId,
    onPosted,
  }: {
    note: string;
    /** The steward organization the reason is posted as. */
    authorProfileId?: string;
    onPosted: () => void;
  }) =>
    createPost.mutate(
      {
        content: note,
        profileId: project.profileId,
        authorProfileId,
      },
      {
        onSuccess: (post) => {
          onPosted();
          archiveWithPost(post.id);
        },
        onError: (error) => {
          logger.error('Project archive reason failed', {
            error,
            projectId: project.id,
          });
          toast.error(t('postError'));
        },
      },
    );

  return { archive, isPending: createPost.isPending || setStatus.isPending };
};
