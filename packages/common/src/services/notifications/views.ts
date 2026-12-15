import { RejectionReason } from '@op/core/decisions';
import { z } from 'zod';

// This module is client-safe: the API encoder and the app import it through
// @op/common/client, so it must not import the database or the event client.

export const PROPOSAL_COMMENT_POSTED = 'proposalComment/posted';
export const COMMENT_POSTED = 'comment/posted';
export const REACTION_ADDED = 'post/reaction-added';
export const REVISION_REQUESTED = 'review/revision-requested';
export const PROPOSAL_MERGED = 'proposal/merged';
export const REVISION_SUBMITTED = 'review/proposal-revision-submitted';
export const PROPOSAL_REJECTED = 'proposal/rejected';
export const PROPOSAL_SUBMITTED = 'proposal/submitted';
export const REVIEW_REMINDER = 'review/reminder-requested';
export const DECISION_UPDATE_POSTED = 'decision/update-posted';
export const PHASE_TRANSITIONED = 'decision/phase-transitioned';
export const PROPOSAL_ADVANCED = 'proposal/advanced';
export const RESULTS_ANNOUNCED = 'decision/results-notified';
export const PROPOSAL_RESULT_ANNOUNCED = 'proposal/result-announced';
export const CONTENT_FLAGGED = 'content/flagged';
export const PROFILE_INVITED = 'profile/invited';
export const PROPOSAL_FOLLOWED = 'proposal/followed';
export const PROFILE_FOLLOWED = 'profile/followed';
export const DECISION_JOINED = 'decision/joined';

export const getProposalPath = ({
  decisionSlug,
  proposalProfileId,
}: {
  decisionSlug: string;
  proposalProfileId: string;
}): string => `/decisions/${decisionSlug}/proposal/${proposalProfileId}`;

export const getProposalEditPath = ({
  decisionSlug,
  proposalProfileId,
}: {
  decisionSlug: string;
  proposalProfileId: string;
}): string => `${getProposalPath({ decisionSlug, proposalProfileId })}/edit`;

export const getReviewAssignmentPath = ({
  decisionSlug,
  assignmentId,
}: {
  decisionSlug: string;
  assignmentId: string;
}): string => `/decisions/${decisionSlug}/reviews/${assignmentId}`;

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

export const getDecisionPath = ({
  decisionSlug,
}: {
  decisionSlug: string;
}): string => `/decisions/${decisionSlug}`;

export const getDecisionUpdatesPath = ({
  decisionSlug,
}: {
  decisionSlug: string;
}): string => `/decisions/${decisionSlug}?panel=updates`;

export const getDecisionCurrentPath = ({
  decisionSlug,
}: {
  decisionSlug: string;
}): string => `/decisions/${decisionSlug}/current`;

export const postCommentSnapshotSchema = z.object({
  commenterName: z.string(),
  commentExcerpt: z.string(),
  parentExcerpt: z.string(),
  parentPostId: z.string(),
  organizationSlug: z.string().nullable(),
  decisionSlug: z.string().nullable(),
  threadPostId: z.string(),
});

export type PostCommentSnapshot = z.infer<typeof postCommentSnapshotSchema>;

export const postReactionSnapshotSchema = z.object({
  reactorName: z.string(),
  reactionType: z.string(),
  postExcerpt: z.string(),
  postId: z.string(),
  organizationSlug: z.string().nullable(),
  decisionSlug: z.string().nullable(),
  proposalProfileId: z.string().nullable(),
  threadPostId: z.string(),
});

export type PostReactionSnapshot = z.infer<typeof postReactionSnapshotSchema>;

export const revisionRequestSnapshotSchema = z.object({
  proposalTitle: z.string(),
  processName: z.string(),
  decisionSlug: z.string().nullable(),
  proposalProfileId: z.string(),
  requestExcerpt: z.string(),
});

export type RevisionRequestSnapshot = z.infer<
  typeof revisionRequestSnapshotSchema
>;

export const revisionSubmittedSnapshotSchema = z.object({
  authorName: z.string(),
  proposalTitle: z.string(),
  processName: z.string(),
  decisionSlug: z.string().nullable(),
  assignmentId: z.string(),
});

export type RevisionSubmittedSnapshot = z.infer<
  typeof revisionSubmittedSnapshotSchema
>;

export const mergeAudiences = ['source', 'target'] as const;

export const proposalMergeSnapshotSchema = z.object({
  audience: z.enum(mergeAudiences),
  sourceTitle: z.string(),
  targetTitle: z.string(),
  processName: z.string(),
  decisionSlug: z.string().nullable(),
  targetProposalProfileId: z.string(),
});

export type ProposalMergeSnapshot = z.infer<typeof proposalMergeSnapshotSchema>;

export const proposalRejectionSnapshotSchema = z.object({
  proposalTitle: z.string(),
  processName: z.string(),
  decisionSlug: z.string().nullable(),
  proposalProfileId: z.string(),
  reason: z.enum(RejectionReason),
  noteExcerpt: z.string().nullable(),
});

export type ProposalRejectionSnapshot = z.infer<
  typeof proposalRejectionSnapshotSchema
>;

export const proposalSubmissionSnapshotSchema = z.object({
  proposalTitle: z.string(),
  processName: z.string(),
  decisionSlug: z.string().nullable(),
  proposalProfileId: z.string(),
});

export type ProposalSubmissionSnapshot = z.infer<
  typeof proposalSubmissionSnapshotSchema
>;

export const reviewReminderSnapshotSchema = z.object({
  processName: z.string(),
  decisionSlug: z.string().nullable(),
  remainingCount: z.number().int(),
});

export type ReviewReminderSnapshot = z.infer<
  typeof reviewReminderSnapshotSchema
>;

export const decisionUpdateSnapshotSchema = z.object({
  authorName: z.string(),
  updateExcerpt: z.string(),
  processName: z.string(),
  decisionSlug: z.string(),
});

export type DecisionUpdateSnapshot = z.infer<
  typeof decisionUpdateSnapshotSchema
>;

export const phaseTransitionSnapshotSchema = z.object({
  processName: z.string(),
  fromPhaseName: z.string(),
  toPhaseName: z.string(),
  decisionSlug: z.string(),
});

export type PhaseTransitionSnapshot = z.infer<
  typeof phaseTransitionSnapshotSchema
>;

export const proposalAdvanceSnapshotSchema = z.object({
  proposalTitle: z.string(),
  phaseName: z.string(),
  processName: z.string(),
  decisionSlug: z.string(),
  proposalProfileId: z.string(),
});

export type ProposalAdvanceSnapshot = z.infer<
  typeof proposalAdvanceSnapshotSchema
>;

export const resultsAnnouncementSnapshotSchema = z.object({
  processName: z.string(),
  phaseName: z.string(),
  decisionSlug: z.string(),
});

export type ResultsAnnouncementSnapshot = z.infer<
  typeof resultsAnnouncementSnapshotSchema
>;

export const proposalResultSnapshotSchema = z.object({
  proposalTitle: z.string(),
  processName: z.string(),
  decisionSlug: z.string(),
  proposalProfileId: z.string(),
  outcome: z.enum(['selected', 'notSelected']),
  // Raw, so the reader's locale formats it.
  amount: z.number().nullable(),
  currency: z.string(),
});

export type ProposalResultSnapshot = z.infer<
  typeof proposalResultSnapshotSchema
>;

export const contentFlaggedSnapshotSchema = z.object({
  contentType: z.enum(['post', 'comment', 'proposal', 'account']),
  // The post excerpt or proposal title; never the moderation reason.
  label: z.string().nullable(),
  decisionSlug: z.string().nullable(),
  proposalProfileId: z.string().nullable(),
});

export type ContentFlaggedSnapshot = z.infer<
  typeof contentFlaggedSnapshotSchema
>;

// The invite row can be deleted by a decline, so the names travel here.
export const profileInviteSnapshotSchema = z.object({
  inviteId: z.string(),
  inviterName: z.string(),
  profileName: z.string(),
});

export type ProfileInviteSnapshot = z.infer<typeof profileInviteSnapshotSchema>;

export const proposalFollowSnapshotSchema = z.object({
  followerName: z.string(),
  proposalTitle: z.string(),
  decisionSlug: z.string(),
  proposalProfileId: z.string(),
});

export type ProposalFollowSnapshot = z.infer<
  typeof proposalFollowSnapshotSchema
>;

export const profileFollowSnapshotSchema = z.object({
  followerName: z.string(),
  followerSlug: z.string(),
  followedOrgName: z.string().nullable(),
});

export type ProfileFollowSnapshot = z.infer<typeof profileFollowSnapshotSchema>;

export const decisionJoinSnapshotSchema = z.object({
  joinerName: z.string(),
  processName: z.string(),
  decisionSlug: z.string(),
});

export type DecisionJoinSnapshot = z.infer<typeof decisionJoinSnapshotSchema>;

// A post in an organization thread opens at the thread's root post.
export const getPostLinkPath = ({
  threadPostId,
  organizationSlug,
  decisionSlug,
  proposalProfileId,
}: {
  threadPostId: string;
  organizationSlug: string | null;
  decisionSlug: string | null;
  proposalProfileId: string | null;
}): string | null => {
  if (organizationSlug) {
    return getPostPath({ organizationSlug, postId: threadPostId });
  }
  if (!decisionSlug) {
    return null;
  }
  return proposalProfileId
    ? getProposalPath({ decisionSlug, proposalProfileId })
    : getDecisionUpdatesPath({ decisionSlug });
};

export interface NotificationView {
  read: (
    snapshot: unknown,
  ) => { snapshot: unknown; href: string | null } | null;
  // The row's text names the actor, so showing the actor's avatar reveals
  // nothing more. A row that hides its actor (a reviewer, a flagger, an admin)
  // must not carry the actor.
  namesActor: boolean;
}

const defineView = <TSnapshot>(
  schema: z.ZodType<TSnapshot>,
  buildHref: (snapshot: TSnapshot) => string | null,
  { namesActor = false }: { namesActor?: boolean } = {},
): NotificationView => ({
  namesActor,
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
    { namesActor: true },
  ),
  [COMMENT_POSTED]: defineView(
    postCommentSnapshotSchema,
    ({ organizationSlug, decisionSlug, threadPostId }) =>
      getPostLinkPath({
        threadPostId,
        organizationSlug,
        decisionSlug,
        proposalProfileId: null,
      }),
    { namesActor: true },
  ),
  [REACTION_ADDED]: defineView(postReactionSnapshotSchema, getPostLinkPath, {
    namesActor: true,
  }),
  [REVISION_REQUESTED]: defineView(
    revisionRequestSnapshotSchema,
    ({ decisionSlug, proposalProfileId }) =>
      decisionSlug
        ? getProposalEditPath({ decisionSlug, proposalProfileId })
        : null,
  ),
  [REVISION_SUBMITTED]: defineView(
    revisionSubmittedSnapshotSchema,
    ({ decisionSlug, assignmentId }) =>
      decisionSlug
        ? getReviewAssignmentPath({ decisionSlug, assignmentId })
        : null,
    { namesActor: true },
  ),
  [PROPOSAL_MERGED]: defineView(
    proposalMergeSnapshotSchema,
    ({ decisionSlug, targetProposalProfileId }) =>
      decisionSlug
        ? getProposalPath({
            decisionSlug,
            proposalProfileId: targetProposalProfileId,
          })
        : null,
  ),
  [PROPOSAL_REJECTED]: defineView(
    proposalRejectionSnapshotSchema,
    ({ decisionSlug, proposalProfileId }) =>
      decisionSlug
        ? getProposalPath({ decisionSlug, proposalProfileId })
        : null,
  ),
  [PROPOSAL_SUBMITTED]: defineView(
    proposalSubmissionSnapshotSchema,
    ({ decisionSlug, proposalProfileId }) =>
      decisionSlug
        ? getProposalPath({ decisionSlug, proposalProfileId })
        : null,
  ),
  [REVIEW_REMINDER]: defineView(
    reviewReminderSnapshotSchema,
    ({ decisionSlug }) =>
      decisionSlug ? getDecisionCurrentPath({ decisionSlug }) : null,
  ),
  [DECISION_UPDATE_POSTED]: defineView(
    decisionUpdateSnapshotSchema,
    ({ decisionSlug }) => getDecisionUpdatesPath({ decisionSlug }),
    { namesActor: true },
  ),
  [PHASE_TRANSITIONED]: defineView(
    phaseTransitionSnapshotSchema,
    ({ decisionSlug }) => getDecisionPath({ decisionSlug }),
  ),
  [PROPOSAL_ADVANCED]: defineView(
    proposalAdvanceSnapshotSchema,
    ({ decisionSlug, proposalProfileId }) =>
      getProposalPath({ decisionSlug, proposalProfileId }),
  ),
  [RESULTS_ANNOUNCED]: defineView(
    resultsAnnouncementSnapshotSchema,
    ({ decisionSlug }) => getDecisionPath({ decisionSlug }),
  ),
  [CONTENT_FLAGGED]: defineView(
    contentFlaggedSnapshotSchema,
    ({ decisionSlug, proposalProfileId }) =>
      decisionSlug && proposalProfileId
        ? getProposalPath({ decisionSlug, proposalProfileId })
        : null,
  ),
  [DECISION_JOINED]: defineView(
    decisionJoinSnapshotSchema,
    ({ decisionSlug }) => getDecisionPath({ decisionSlug }),
    { namesActor: true },
  ),
  [PROFILE_FOLLOWED]: defineView(
    profileFollowSnapshotSchema,
    ({ followerSlug }) => `/profile/${followerSlug}`,
    { namesActor: true },
  ),
  [PROFILE_INVITED]: defineView(profileInviteSnapshotSchema, () => null, {
    namesActor: true,
  }),
  [PROPOSAL_FOLLOWED]: defineView(
    proposalFollowSnapshotSchema,
    ({ decisionSlug, proposalProfileId }) =>
      getProposalPath({ decisionSlug, proposalProfileId }),
    { namesActor: true },
  ),
  [PROPOSAL_RESULT_ANNOUNCED]: defineView(
    proposalResultSnapshotSchema,
    ({ decisionSlug, proposalProfileId }) =>
      getProposalPath({ decisionSlug, proposalProfileId }),
  ),
};

export const getNotificationView = (verb: string): NotificationView | null =>
  Object.hasOwn(notificationViews, verb)
    ? (notificationViews[verb] ?? null)
    : null;
