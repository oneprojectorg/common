import {
  COMMENT_POSTED,
  CONTENT_FLAGGED,
  DECISION_UPDATE_POSTED,
  OWN_ACTIVITY_VERBS,
  PHASE_TRANSITIONED,
  PROPOSAL_ADVANCED,
  DECISION_JOINED,
  PROFILE_FOLLOWED,
  PROFILE_INVITED,
  PROPOSAL_FOLLOWED,
  PROPOSAL_COMMENT_POSTED,
  PROPOSAL_RESULT_ANNOUNCED,
  PROPOSAL_MERGED,
  PROPOSAL_REJECTED,
  PROPOSAL_SUBMITTED,
  REVIEW_REMINDER,
  REACTION_ADDED,
  RESULTS_ANNOUNCED,
  REVISION_REQUESTED,
  REVISION_SUBMITTED,
  contentFlaggedSnapshotSchema,
  decisionUpdateSnapshotSchema,
  phaseTransitionSnapshotSchema,
  proposalAdvanceSnapshotSchema,
  proposalResultSnapshotSchema,
  resultsAnnouncementSnapshotSchema,
  postCommentSnapshotSchema,
  postReactionSnapshotSchema,
  decisionJoinSnapshotSchema,
  profileFollowSnapshotSchema,
  profileInviteSnapshotSchema,
  proposalFollowSnapshotSchema,
  proposalCommentSnapshotSchema,
  proposalMergeSnapshotSchema,
  proposalRejectionSnapshotSchema,
  proposalSubmissionSnapshotSchema,
  reviewReminderSnapshotSchema,
  revisionRequestSnapshotSchema,
  revisionSubmittedSnapshotSchema,
} from '@op/common/client';
import { notificationCategories } from '@op/db/schema';
import { z } from 'zod';

export const notificationActivityEncoder = z.object({
  id: z.string(),
  actorId: z.string().nullable(),
  objectType: z.string().nullable(),
  objectId: z.string().nullable(),
  targetType: z.string().nullable(),
  targetId: z.string().nullable(),
  createdAt: z.string().nullable(),
});

// Present only when the row names its actor; see NotificationView.namesActor.
export const notificationActorEncoder = z.object({
  id: z.string(),
  name: z.string(),
  avatarImage: z.object({ id: z.string(), name: z.string() }).nullable(),
});

// Present only when the row does not name its actor. A decision's cover or a
// profile's logo stands in for the actor's avatar.
export const notificationSubjectImageEncoder = z.object({
  kind: z.enum(['cover', 'logo']),
  image: z.object({ id: z.string(), name: z.string() }),
});

// Rows of one verb on one target that collapse into one list row. faces is
// empty when the row does not name its actor.
export const notificationGroupEncoder = z.object({
  ids: z.array(z.string()),
  actorCount: z.number().int(),
  faces: z.array(notificationActorEncoder),
});

const notificationBase = {
  id: z.string(),
  category: z.enum(notificationCategories),
  actionRequired: z.boolean(),
  seenAt: z.string().nullable(),
  readAt: z.string().nullable(),
  resolvedAt: z.string().nullable(),
  createdAt: z.string().nullable(),
  href: z.string().nullable(),
  activity: notificationActivityEncoder,
  actor: notificationActorEncoder.nullable(),
  subjectImage: notificationSubjectImageEncoder.nullable(),
  group: notificationGroupEncoder.nullable(),
};

export const notificationEncoder = z.discriminatedUnion('verb', [
  z.object({
    ...notificationBase,
    verb: z.literal(PROPOSAL_COMMENT_POSTED),
    snapshot: proposalCommentSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(COMMENT_POSTED),
    snapshot: postCommentSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(REACTION_ADDED),
    snapshot: postReactionSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(REVISION_REQUESTED),
    snapshot: revisionRequestSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(REVISION_SUBMITTED),
    snapshot: revisionSubmittedSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(PROPOSAL_MERGED),
    snapshot: proposalMergeSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(PROPOSAL_REJECTED),
    snapshot: proposalRejectionSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(PROPOSAL_SUBMITTED),
    snapshot: proposalSubmissionSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(REVIEW_REMINDER),
    snapshot: reviewReminderSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(DECISION_UPDATE_POSTED),
    snapshot: decisionUpdateSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(PHASE_TRANSITIONED),
    snapshot: phaseTransitionSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(PROPOSAL_ADVANCED),
    snapshot: proposalAdvanceSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(RESULTS_ANNOUNCED),
    snapshot: resultsAnnouncementSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(PROPOSAL_RESULT_ANNOUNCED),
    snapshot: proposalResultSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(CONTENT_FLAGGED),
    snapshot: contentFlaggedSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(PROFILE_INVITED),
    snapshot: profileInviteSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(PROPOSAL_FOLLOWED),
    snapshot: proposalFollowSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(PROFILE_FOLLOWED),
    snapshot: profileFollowSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(DECISION_JOINED),
    snapshot: decisionJoinSnapshotSchema,
  }),
]);

export type NotificationEncoded = z.infer<typeof notificationEncoder>;

export const ownActivityEncoder = z.object({
  id: z.string(),
  verb: z.enum(OWN_ACTIVITY_VERBS),
  title: z.string(),
  context: z.string().nullable(),
  href: z.string().nullable(),
  createdAt: z.string().nullable(),
});

export type OwnActivityEncoded = z.infer<typeof ownActivityEncoder>;
