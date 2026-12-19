import { trpc } from '@op/api/client';
import type { ProjectWithAccess } from '@op/api/encoders';

/** Refetches what an archive or a restore changes: the page, the timeline, the History and the list. */
export const useRefreshProjectStatus = ({
  id,
  profileId,
}: Pick<ProjectWithAccess, 'id' | 'profileId'>) => {
  const utils = trpc.useUtils();

  return () => {
    void utils.projects.get.invalidate();
    void utils.projects.list.invalidate();
    void utils.projects.listStatusUpdates.invalidate({ projectId: id });
    void utils.projects.listHistory.invalidate({ projectId: id });
    void utils.posts.listProfilePosts.invalidate({ profileId });
  };
};
