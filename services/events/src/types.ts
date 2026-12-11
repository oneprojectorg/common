import { RejectionReason } from '@op/core/decisions';
import { SMS_KEYWORDS } from '@op/core/sms';
import { z } from 'zod';

// Mirrors the db `moderation_item_type` enum values; kept as a plain string
// union so it flows cleanly through the service layer without enum coercion.
const moderationItemType = z.enum(['proposal', 'post', 'user']);

// A `decision_category_reviewers` row of a develop phase.
const categoryAssignmentSchema = z.object({
  processInstanceId: z.string().uuid(),
  phaseId: z.string().min(1),
  taxonomyTermId: z.string().uuid(),
  reviewerProfileId: z.string().uuid(),
});

// Mirrors an entry of `proposalExportReviewFieldsSchema` in `@op/common`, which
// this package cannot import. `exportProposals` stops compiling if they drift.
const proposalExportReviewFieldSchema = z.object({
  key: z.string().min(1).max(200),
  phaseId: z.string().min(1).max(200).optional(),
});

// Mirrors `proposalExportFieldKeysSchema` in `@op/common`.
const proposalExportFieldKeysSchema = z
  .array(z.string().min(1).max(200))
  .max(200)
  .optional();

export const Events = {
  // Carries only the item ref: the workflow resolves the item's current text
  // and attachments itself at review time. Snapshotting content into the
  // event was wrong for collab-doc proposals (their prose lives in TipTap
  // fragments, not proposalData) and would review stale text after edits.
  contentSubmitted: {
    name: 'content/submitted' as const,
    schema: z.object({
      itemType: moderationItemType,
      itemId: z.string().uuid(),
    }),
  },
  contentFlagged: {
    name: 'content/flagged' as const,
    schema: z.object({
      itemType: moderationItemType,
      itemId: z.string().uuid(),
      moderationFlagId: z.string().uuid(),
    }),
  },
  postReactionAdded: {
    name: 'post/reaction-added' as const,
    schema: z.object({
      sourceProfileId: z.string(),
      postId: z.string(),
      // Absent from events sent before the reaction id was added.
      reactionId: z.string().optional(),
      reactionType: z.string(),
    }),
  },
  // Carries no filters. An export used to inherit whatever the list had been
  // narrowed to, which made the same button produce a different file depending
  // on state the admin could not see from the CSV. What it covers is now fixed
  // by the job: every non-draft proposal in the instance's current phase.
  proposalExportRequested: {
    name: 'proposal/export-requested' as const,
    schema: z.object({
      exportId: z.string().uuid(),
      processInstanceId: z.string().uuid(),
      proposalIds: z.array(z.uuid()).optional(),
      userId: z.string().uuid(),
      format: z.enum(['csv']),
      reviewFields: z.array(proposalExportReviewFieldSchema).max(50).optional(),
      includeReviews: z.boolean().optional(),
      includeSources: z.boolean().optional(),
      proposalFields: proposalExportFieldKeysSchema,
    }),
  },
  personalDataExportRequested: {
    name: 'user/personal-data-export-requested' as const,
    schema: z.object({
      exportId: z.string().uuid(),
      userId: z.string().uuid(),
    }),
  },
  personalDataExportFileStored: {
    name: 'user/personal-data-export-file-stored' as const,
    schema: z.object({
      exportId: z.string().uuid(),
      userId: z.string().uuid(),
      fileName: z.string(),
    }),
  },
  profileInviteSent: {
    name: 'profile/invites-sent' as const,
    schema: z.object({
      senderProfileId: z.string(),
      inviteIds: z.array(z.string()),
      invitations: z.array(
        z.object({
          email: z.string().email(),
          inviterName: z.string(),
          profileName: z.string(),
          inviteUrl: z.string().url(),
          personalMessage: z.string().optional(),
        }),
      ),
    }),
  },
  // Only an accepted invite to a decision; a member's stale invite writes none.
  decisionJoined: {
    name: 'decision/joined' as const,
    schema: z.object({
      decisionProfileId: z.string().uuid(),
      joinedProfileId: z.string().uuid(),
      inviteId: z.string().uuid(),
    }),
  },
  // Only a new follow of a person or an org: a repeat follow writes no event.
  profileFollowed: {
    name: 'profile/followed' as const,
    schema: z.object({
      followerProfileId: z.string().uuid(),
      followedProfileId: z.string().uuid(),
      // Absent from events sent before the relationship id was added.
      relationshipId: z.string().uuid().optional(),
    }),
  },
  // Only a new follow of a proposal: a repeat follow writes no event.
  proposalFollowed: {
    name: 'proposal/followed' as const,
    schema: z.object({
      followerProfileId: z.string().uuid(),
      proposalProfileId: z.string().uuid(),
      proposalId: z.string().uuid(),
      // Absent from events sent before the relationship id was added.
      relationshipId: z.string().uuid().optional(),
    }),
  },
  proposalSubmitted: {
    name: 'proposal/submitted' as const,
    schema: z.object({
      proposalId: z.string().uuid(),
      sourceProfileId: z.string().uuid(),
    }),
  },
  // Emitted only for decision profiles. Role-id arrays are a narrowing hint —
  // consumers must re-derive state from the DB.
  decisionMemberRolesChanged: {
    name: 'decision/member-roles-changed' as const,
    schema: z.object({
      decisionProfileId: z.string().uuid(),
      authUserId: z.string().uuid(),
      addedRoleIds: z.array(z.string().uuid()),
      removedRoleIds: z.array(z.string().uuid()),
    }),
  },
  phaseTransitioned: {
    name: 'decision/phase-transitioned' as const,
    schema: z.object({
      processInstanceId: z.string().uuid(),
      fromPhaseId: z.string().min(1),
      toPhaseId: z.string().min(1),
      // Absent from events sent before the transition id was added.
      transitionHistoryId: z.string().uuid().optional(),
    }),
  },
  manualSelectionsConfirmed: {
    name: 'decision/manual-selections-confirmed' as const,
    schema: z.object({
      processInstanceId: z.string().uuid(),
      fromPhaseId: z.string().min(1),
      toPhaseId: z.string().min(1),
      // Absent from events sent before the transition id was added.
      transitionHistoryId: z.string().uuid().optional(),
    }),
  },
  // One per confirmed category assignment, also when other assignments of
  // the category are not confirmed yet. The consumer reads the rows to know
  // if the category is complete.
  categoryDevelopmentConfirmed: {
    name: 'decision/category-development-confirmed' as const,
    schema: categoryAssignmentSchema,
  },
  categoryDevelopmentUnconfirmed: {
    name: 'decision/category-development-unconfirmed' as const,
    schema: categoryAssignmentSchema,
  },
  // Refs only, both addressed by id: a revert retires the result row, and any
  // later transition would hide the copy. The message bodies live on the
  // transition row.
  decisionResultsNotified: {
    name: 'decision/results-notified' as const,
    schema: z.object({
      processInstanceId: z.string().uuid(),
      /** Final phase only. */
      processResultId: z.string().uuid().optional(),
      transitionHistoryId: z.string().uuid(),
      /** The phase whose membership defines the not-selected audience. */
      previousPhaseId: z.string().min(1),
    }),
  },
  voteSubmitted: {
    name: 'vote/submitted' as const,
    schema: z.object({
      voteSubmissionId: z.string().uuid(),
      processInstanceId: z.string().uuid(),
    }),
  },
  reviewPhaseEndingSoon: {
    name: 'review/phase-ending-soon' as const,
    schema: z.object({
      processInstanceId: z.string().uuid(),
      phaseId: z.string().min(1),
      reminderWindowEnd: z.string().min(1),
    }),
  },
  // Carries the ids and the message: no table records a reminder yet.
  reviewReminderRequested: {
    name: 'review/reminder-requested' as const,
    schema: z.object({
      batchId: z.string().min(1),
      processInstanceId: z.string().uuid(),
      phaseId: z.string().min(1),
      reviewerProfileIds: z.array(z.string().uuid()).min(1).optional(),
      message: z.string().min(1),
    }),
  },
  reviewProposalRevisionSubmitted: {
    name: 'review/proposal-revision-submitted' as const,
    schema: z.object({
      proposalId: z.string().uuid(),
      proposalHistoryId: z.string().uuid(),
      revisionRequestIds: z.array(z.string().uuid()).min(1),
      sourceProfileId: z.string().uuid(),
    }),
  },
  reviewRevisionRequested: {
    name: 'review/revision-requested' as const,
    schema: z.object({
      assignmentId: z.string().uuid(),
      revisionRequestId: z.string().uuid(),
      sourceProfileId: z.string().uuid(),
    }),
  },
  // Emitted from submitReview only; updateReview must not re-send it.
  reviewSubmitted: {
    name: 'review/submitted' as const,
    schema: z.object({
      assignmentId: z.string().uuid(),
    }),
  },
  decisionUpdatePosted: {
    name: 'decision/update-posted' as const,
    schema: z.object({
      postId: z.string().uuid(),
      targetProfileId: z.string().uuid(),
      authorProfileId: z.string().uuid(),
    }),
  },
  commentPosted: {
    name: 'comment/posted' as const,
    schema: z.object({
      postId: z.string().uuid(),
      parentPostId: z.string().uuid(),
      authorProfileId: z.string().uuid(),
    }),
  },
  proposalCommentPosted: {
    name: 'proposalComment/posted' as const,
    schema: z.object({
      postId: z.string().uuid(),
      proposalId: z.string().uuid(),
      authorProfileId: z.string().uuid(),
    }),
  },
  proposalCommentNotified: {
    name: 'proposalComment/notified' as const,
    schema: z.object({
      postId: z.string().uuid(),
      proposalId: z.string().uuid(),
      authorProfileId: z.string().uuid(),
    }),
  },
  // Keyed on the edge, not the proposal pair: the edge soft-deletes on unmerge,
  // so the notification can re-check the merge before announcing it.
  proposalMerged: {
    name: 'proposal/merged' as const,
    schema: z.object({
      relationshipId: z.string().uuid(),
      // Dropped from the recipient lists.
      actorAuthUserId: z.string().uuid(),
      sourceProfileId: z.string().uuid(),
    }),
  },
  // Unlike every other notification here, the payload is the carrier rather than
  // a ref to re-read: nothing stores the reason or the note, so the email can
  // only get them from the event. Everything else about the rejection — whether
  // it still stands, who hears about it — is still re-read at send time.
  proposalRejected: {
    name: 'proposal/rejected' as const,
    schema: z.object({
      proposalId: z.string().uuid(),
      reason: z.enum(RejectionReason),
      note: z.string().optional(),
      // Dropped from the recipient list.
      actorAuthUserId: z.string().uuid(),
      sourceProfileId: z.string().uuid(),
    }),
  },
  smsInboundReceived: {
    name: 'sms/inbound.received' as const,
    schema: z.object({
      from: z.string(),
      messageSid: z.string(),
      code: z.string().nullable(),
      keyword: z
        .enum([...SMS_KEYWORDS, 'join'])
        .nullable()
        .transform((value) => (value === 'join' ? null : value)),
      argument: z.string().nullable().default(null),
      to: z.string().nullable().default(null),
      body: z.string().nullable().default(null),
      // The account at receipt time, resolved once in the webhook. Absent on
      // an event recorded before the field existed or when the lookup failed;
      // consumers then resolve the account themselves.
      authUserId: z.string().nullable().optional(),
    }),
  },
} as const;
