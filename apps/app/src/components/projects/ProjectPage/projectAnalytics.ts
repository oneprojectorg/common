import posthog from 'posthog-js';

export const trackProjectLinkCopied = ({
  projectId,
}: {
  projectId: string;
}) => {
  posthog.capture('project_link_copied', { project_id: projectId });
};
