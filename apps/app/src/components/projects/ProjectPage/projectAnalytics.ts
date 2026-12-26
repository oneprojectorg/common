import posthog from 'posthog-js';

export const trackProjectLinkCopied = ({
  projectId,
}: {
  projectId: string;
}) => {
  posthog.capture('project_link_copied', { project_id: projectId });
};

/** The Archive dialog opened. The archive itself is `project_status_changed`. */
export const trackProjectArchiveStarted = ({
  projectId,
}: {
  projectId: string;
}) => {
  posthog.capture('project_archive_started', { project_id: projectId });
};

/** The Archive dialog closed without an archive. */
export const trackProjectArchiveDismissed = ({
  projectId,
}: {
  projectId: string;
}) => {
  posthog.capture('project_archive_dismissed', { project_id: projectId });
};
