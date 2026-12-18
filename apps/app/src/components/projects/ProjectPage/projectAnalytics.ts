import posthog from 'posthog-js';

export const trackProjectLinkCopied = ({
  projectId,
}: {
  projectId: string;
}) => {
  posthog.capture('project_link_copied', { project_id: projectId });
};

export const trackProjectFollowed = ({ projectId }: { projectId: string }) => {
  posthog.capture('project_followed', { project_id: projectId });
};

export const trackProjectUnfollowed = ({
  projectId,
}: {
  projectId: string;
}) => {
  posthog.capture('project_unfollowed', { project_id: projectId });
};
