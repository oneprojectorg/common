import { z } from 'zod';

// This module is client-safe: the API encoder and the app import it through
// @op/common/client, so it must not import the database or the event client.

export const PROPOSAL_COMMENT_POSTED = 'proposalComment/posted';
export const COMMENT_POSTED = 'comment/posted';
export const PROJECT_UPDATE_POSTED = 'projectUpdate/posted';
export const PROJECT_STEWARD_ASKED = 'projectSteward/asked';
export const PROJECT_STEWARD_ACCEPTED = 'projectSteward/accepted';
export const PROJECT_STEWARD_DECLINED = 'projectSteward/declined';
export const PROJECT_ARCHIVED = 'project/archived';
/** A system verb: no one acted, so the activity has no actor. */
export const PROJECT_UPDATE_DUE = 'update_due';

export const getProposalPath = ({
  decisionSlug,
  proposalProfileId,
}: {
  decisionSlug: string;
  proposalProfileId: string;
}): string => `/decisions/${decisionSlug}/proposal/${proposalProfileId}`;

export const proposalCommentSnapshotSchema = z.object({
  commenterName: z.string(),
  proposalTitle: z.string(),
  processName: z.string(),
  decisionSlug: z.string().nullable(),
  proposalProfileId: z.string(),
  commentExcerpt: z.string(),
});

export type ProposalCommentSnapshot = z.infer<
  typeof proposalCommentSnapshotSchema
>;

export const getPostPath = ({
  organizationSlug,
  postId,
}: {
  organizationSlug: string;
  postId: string;
}): string => `/profile/${organizationSlug}/posts/${postId}`;

export const getDecisionUpdatesPath = ({
  decisionSlug,
}: {
  decisionSlug: string;
}): string => `/decisions/${decisionSlug}?panel=updates`;

export const postCommentSnapshotSchema = z.object({
  commenterName: z.string(),
  commentExcerpt: z.string(),
  parentExcerpt: z.string(),
  parentPostId: z.string(),
  organizationSlug: z.string().nullable(),
  decisionSlug: z.string().nullable(),
  // Rows recorded before replies carried the proposal have no such field.
  proposalProfileId: z.string().nullish(),
  // Set on a reply to a project update; older rows have no such fields.
  projectName: z.string().nullish(),
  projectSlug: z.string().nullish(),
  threadPostId: z.string(),
});

export type PostCommentSnapshot = z.infer<typeof postCommentSnapshotSchema>;

export const getProjectPath = ({ projectSlug }: { projectSlug: string }) =>
  `/projects/${projectSlug}`;

export const PROJECT_UPDATE_THREAD_PARAM = 'update';

export const getProjectUpdateThreadPath = ({
  projectSlug,
  updateId,
}: {
  projectSlug: string;
  updateId: string;
}) =>
  `${getProjectPath({ projectSlug })}?${new URLSearchParams({
    [PROJECT_UPDATE_THREAD_PARAM]: updateId,
  }).toString()}`;

export const projectUpdateSnapshotSchema = z.object({
  authorName: z.string(),
  projectName: z.string(),
  projectSlug: z.string(),
  updateExcerpt: z.string(),
});

export type ProjectUpdateSnapshot = z.infer<typeof projectUpdateSnapshotSchema>;

export const projectStewardAskedSnapshotSchema = z.object({
  askerName: z.string(),
  organizationName: z.string(),
  projectName: z.string(),
  projectSlug: z.string(),
});

export type ProjectStewardAskedSnapshot = z.infer<
  typeof projectStewardAskedSnapshotSchema
>;

/** An asked organization's answer: it accepted or declined. */
export const projectStewardAnswerSnapshotSchema = z.object({
  organizationName: z.string(),
  projectName: z.string(),
  projectSlug: z.string(),
});

export type ProjectStewardAnswerSnapshot = z.infer<
  typeof projectStewardAnswerSnapshotSchema
>;

export const projectArchivedSnapshotSchema = z.object({
  projectName: z.string(),
  projectSlug: z.string(),
  /** The reason the archive gave. */
  noteExcerpt: z.string(),
});

export type ProjectArchivedSnapshot = z.infer<
  typeof projectArchivedSnapshotSchema
>;

export const projectUpdateDueSnapshotSchema = z.object({
  projectName: z.string(),
  projectSlug: z.string(),
  /** The UTC day the update is due, `YYYY-MM-DD`. */
  dueOn: z.string(),
  /** When the stewards last posted an update. Null when they never did. */
  lastUpdatedAt: z.string().nullable(),
});

export type ProjectUpdateDueSnapshot = z.infer<
  typeof projectUpdateDueSnapshotSchema
>;

export interface NotificationView {
  read: (
    snapshot: unknown,
  ) => { snapshot: unknown; href: string | null } | null;
}

const defineView = <TSnapshot>(
  schema: z.ZodType<TSnapshot>,
  buildHref: (snapshot: TSnapshot) => string | null,
): NotificationView => ({
  read: (raw) => {
    const parsed = schema.safeParse(raw);
    return parsed.success
      ? { snapshot: parsed.data, href: buildHref(parsed.data) }
      : null;
  },
});

const notificationViews: Record<string, NotificationView> = {
  [PROPOSAL_COMMENT_POSTED]: defineView(
    proposalCommentSnapshotSchema,
    ({ decisionSlug, proposalProfileId }) =>
      decisionSlug
        ? getProposalPath({ decisionSlug, proposalProfileId })
        : null,
  ),
  [COMMENT_POSTED]: defineView(
    postCommentSnapshotSchema,
    ({
      organizationSlug,
      decisionSlug,
      proposalProfileId,
      projectSlug,
      threadPostId,
    }) => {
      if (projectSlug) {
        return getProjectUpdateThreadPath({
          projectSlug,
          updateId: threadPostId,
        });
      }
      if (organizationSlug) {
        return getPostPath({ organizationSlug, postId: threadPostId });
      }
      if (!decisionSlug) {
        return null;
      }
      return proposalProfileId
        ? getProposalPath({ decisionSlug, proposalProfileId })
        : getDecisionUpdatesPath({ decisionSlug });
    },
  ),
  [PROJECT_UPDATE_POSTED]: defineView(
    projectUpdateSnapshotSchema,
    ({ projectSlug }) => getProjectPath({ projectSlug }),
  ),
  [PROJECT_STEWARD_ASKED]: defineView(
    projectStewardAskedSnapshotSchema,
    ({ projectSlug }) => getProjectPath({ projectSlug }),
  ),
  [PROJECT_STEWARD_ACCEPTED]: defineView(
    projectStewardAnswerSnapshotSchema,
    ({ projectSlug }) => getProjectPath({ projectSlug }),
  ),
  [PROJECT_STEWARD_DECLINED]: defineView(
    projectStewardAnswerSnapshotSchema,
    ({ projectSlug }) => getProjectPath({ projectSlug }),
  ),
  [PROJECT_ARCHIVED]: defineView(
    projectArchivedSnapshotSchema,
    ({ projectSlug }) => getProjectPath({ projectSlug }),
  ),
  [PROJECT_UPDATE_DUE]: defineView(
    projectUpdateDueSnapshotSchema,
    ({ projectSlug }) => getProjectPath({ projectSlug }),
  ),
};

export const getNotificationView = (verb: string): NotificationView | null =>
  Object.hasOwn(notificationViews, verb)
    ? (notificationViews[verb] ?? null)
    : null;
