import { db } from '@op/db/client';
import {
  ProposalReviewRequestState,
  ProcessStatus,
  ProposalStatus,
  activities,
  decisionTransitionProposals,
  moderationFlags,
  postReactions,
  profileRelationships,
  posts,
  processInstances,
  proposalRelationships,
  proposalReviewRequests,
  proposals,
  stateTransitionHistory,
} from '@op/db/schema';
import {
  type Column,
  type SQL,
  and,
  eq,
  exists,
  inArray,
  isNull,
  ne,
  sql,
} from 'drizzle-orm';

import { noActiveModerationFlag } from '../moderation/moderationVisibility';

type VisibilityRule = (id: Column) => SQL;

const visiblePost: VisibilityRule = (id) =>
  sql`(${exists(db.select({ id: posts.id }).from(posts).where(eq(posts.id, id)))} and ${noActiveModerationFlag('post', id)})`;

// An unfollow deletes the follow row.
const followStands: VisibilityRule = (id) =>
  exists(
    db
      .select({ id: profileRelationships.id })
      .from(profileRelationships)
      .where(eq(profileRelationships.id, id)),
  );

const objectRules: Record<string, VisibilityRule> = {
  post: visiblePost,
  // Shown while the flag stands; a dismissed flag clears the row.
  moderationFlag: (id) =>
    exists(
      db
        .select({ id: moderationFlags.id })
        .from(moderationFlags)
        .where(
          and(
            eq(moderationFlags.id, id),
            inArray(moderationFlags.status, ['flagged', 'confirmed']),
          ),
        ),
    ),
  proposalFollow: (id) => followStands(id),
  profileFollow: (id) => followStands(id),
  postReaction: (id) =>
    exists(
      db
        .select({ id: postReactions.id })
        .from(postReactions)
        .where(eq(postReactions.id, id)),
    ),
  // An unmerge soft-deletes the edge. A moderation takedown of the source
  // leaves the edge, but the row shows the source title.
  proposalMerge: (id) =>
    exists(
      db
        .select({ id: proposalRelationships.id })
        .from(proposalRelationships)
        .innerJoin(
          proposals,
          eq(proposals.id, proposalRelationships.sourceProposalId),
        )
        .where(
          and(
            eq(proposalRelationships.id, id),
            isNull(proposalRelationships.deletedAt),
            isNull(proposals.deletedAt),
            isNull(proposals.moderationDetachedAt),
          ),
        ),
    ),
  // An undo moves the proposal out of REJECTED.
  proposalRejection: (id) =>
    exists(
      db
        .select({ id: proposals.id })
        .from(proposals)
        .where(
          and(
            eq(proposals.id, id),
            eq(proposals.status, ProposalStatus.REJECTED),
          ),
        ),
    ),
  // An unsubmit moves a developed proposal back to DRAFT.
  proposalSubmission: (id) =>
    exists(
      db
        .select({ id: proposals.id })
        .from(proposals)
        .where(
          and(eq(proposals.id, id), ne(proposals.status, ProposalStatus.DRAFT)),
        ),
    ),
  // A revert deletes the transition, and its attachments with it.
  phaseTransition: (id) =>
    exists(
      db
        .select({ id: stateTransitionHistory.id })
        .from(stateTransitionHistory)
        .where(eq(stateTransitionHistory.id, id)),
    ),
  // An admin who changes the selection deletes the proposal's attachment.
  proposalAdvance: (id) =>
    exists(
      db
        .select({ id: decisionTransitionProposals.id })
        .from(decisionTransitionProposals)
        .where(eq(decisionTransitionProposals.id, id)),
    ),
  // A withdrawn request leaves nothing to confirm.
  proposalReviewRequest: (id) =>
    exists(
      db
        .select({ id: proposalReviewRequests.id })
        .from(proposalReviewRequests)
        .where(
          and(
            eq(proposalReviewRequests.id, id),
            ne(
              proposalReviewRequests.state,
              ProposalReviewRequestState.CANCELLED,
            ),
          ),
        ),
    ),
};

const targetRules: Record<string, VisibilityRule> = {
  post: visiblePost,
  // A decision in draft is hidden from its participants.
  decision: (id) =>
    exists(
      db
        .select({ id: processInstances.id })
        .from(processInstances)
        .where(
          and(
            eq(processInstances.profileId, id),
            ne(processInstances.status, ProcessStatus.DRAFT),
          ),
        ),
    ),
  proposal: (id) =>
    exists(
      db
        .select({ id: proposals.id })
        .from(proposals)
        .where(
          and(
            eq(proposals.id, id),
            isNull(proposals.deletedAt),
            isNull(proposals.moderationDetachedAt),
          ),
        ),
    ),
};

const ruleClauses = (
  typeColumn: Column,
  idColumn: Column,
  rules: Record<string, VisibilityRule>,
): Array<SQL> =>
  Object.entries(rules).map(
    ([type, rule]) =>
      sql`(${typeColumn} is distinct from ${type} or ${rule(idColumn)})`,
  );

export const hasVisibleSource = (): SQL =>
  sql`(${sql.join(
    [
      ...ruleClauses(activities.objectType, activities.objectId, objectRules),
      ...ruleClauses(activities.targetType, activities.targetId, targetRules),
    ],
    sql` and `,
  )})`;
