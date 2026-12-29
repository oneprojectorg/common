import { RejectionReason, proposalExportScopeSchema } from '@op/core/decisions';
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
      scope: proposalExportScopeSchema,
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
      inviteIds: z.array(z.string()).optional(),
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
  proposalSubmitted: {
    name: 'proposal/submitted' as const,
    schema: z.object({
      proposalId: z.string().uuid(),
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
    }),
  },
  manualSelectionsConfirmed: {
    name: 'decision/manual-selections-confirmed' as const,
    schema: z.object({
      processInstanceId: z.string().uuid(),
      fromPhaseId: z.string().min(1),
      toPhaseId: z.string().min(1),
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
    }),
  },
  reviewRevisionRequested: {
    name: 'review/revision-requested' as const,
    schema: z.object({
      assignmentId: z.string().uuid(),
      revisionRequestId: z.string().uuid(),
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
      /** The account that posted the reply for its author. */
      posterAuthUserId: z.string().uuid().optional(),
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
  projectUpdatePosted: {
    name: 'projectUpdate/posted' as const,
    schema: z.object({
      postId: z.string().uuid(),
      projectProfileId: z.string().uuid(),
      authorProfileId: z.string().uuid(),
      /** The account that posted the update for its author. Absent on events from before it was added. */
      posterAuthUserId: z.string().uuid().optional(),
    }),
  },
  projectUpdateNotified: {
    name: 'projectUpdate/notified' as const,
    schema: z.object({
      postId: z.string().uuid(),
      projectProfileId: z.string().uuid(),
      authorProfileId: z.string().uuid(),
      /** The account that posted the update for its author. Absent on events from before it was added. */
      posterAuthUserId: z.string().uuid().optional(),
    }),
  },
  // One per organization asked; the asker's accounts never hear about it.
  projectStewardAsked: {
    name: 'projectSteward/asked' as const,
    schema: z.object({
      projectProfileId: z.string().uuid(),
      stewardProfileId: z.string().uuid(),
      actorAuthUserId: z.string().uuid(),
    }),
  },
  // The email for one steward ask, after its in-app notifications exist.
  projectStewardAskNotified: {
    name: 'projectStewardAsk/notified' as const,
    schema: z.object({
      projectProfileId: z.string().uuid(),
      stewardProfileId: z.string().uuid(),
      actorAuthUserId: z.string().uuid(),
      /** The id of the `projectSteward/asked` event, which keys its activity. */
      askEventId: z.string(),
    }),
  },
  // Read by the link row: a declined link stays as history, and an
  // organization asked again gets a new row.
  projectStewardAccepted: {
    name: 'projectSteward/accepted' as const,
    schema: z.object({
      stewardLinkId: z.string().uuid(),
      projectProfileId: z.string().uuid(),
      stewardProfileId: z.string().uuid(),
      actorAuthUserId: z.string().uuid(),
    }),
  },
  projectStewardDeclined: {
    name: 'projectSteward/declined' as const,
    schema: z.object({
      stewardLinkId: z.string().uuid(),
      projectProfileId: z.string().uuid(),
      stewardProfileId: z.string().uuid(),
      actorAuthUserId: z.string().uuid(),
    }),
  },
  // Read by the status row: a project restored before the fan-out notifies nobody.
  projectArchived: {
    name: 'project/archived' as const,
    schema: z.object({
      statusUpdateId: z.string().uuid(),
      projectProfileId: z.string().uuid(),
      actorAuthUserId: z.string().uuid(),
    }),
  },
  // A project's update is due today; the stewards get one reminder for each due date.
  projectUpdateDue: {
    name: 'project/update-due' as const,
    schema: z.object({
      projectId: z.string().uuid(),
      /** The UTC day the update is due, `YYYY-MM-DD`. */
      dueOn: z.string(),
    }),
  },
  // The email for one archive, after its in-app notifications exist.
  projectArchiveNotified: {
    name: 'projectArchive/notified' as const,
    schema: z.object({
      statusUpdateId: z.string().uuid(),
      projectProfileId: z.string().uuid(),
      actorAuthUserId: z.string().uuid(),
      /** The id of the `project/archived` event, which keys its activity. */
      archiveEventId: z.string(),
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
