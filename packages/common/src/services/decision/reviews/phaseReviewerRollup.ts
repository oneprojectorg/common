import {
  type SQL,
  type SQLWrapper,
  aliasedTable,
  and,
  asc,
  db,
  eq,
  exists,
  ilike,
  inArray,
  isNull,
  or,
  sql,
} from '@op/db/client';
import {
  ProposalReviewAssignmentStatus,
  ProposalReviewState,
  authUsers,
  processPseudonyms,
  profiles,
  proposalReviewAssignments,
  proposalReviews,
  users,
} from '@op/db/schema';

import { toAccountContact } from '../../profile/schemas/accountContact';
import { pseudonymousProfileIdSql } from '../pseudonymousProfileId';
import type { ReviewerStatus } from '../schemas/reviewAssignments';
import type { EligibleReviewerSchema } from '../schemas/reviews';
import { escapeLikePattern, splitSearchWords } from '../utils/search';
import { eligibleAssignmentPredicate } from './assignmentEligibility';

export type PhaseReviewerRollup = ReturnType<typeof buildPhaseReviewerRollup>;

export function openAssignmentFilter(): SQL | undefined {
  return and(
    inArray(proposalReviewAssignments.status, [
      ProposalReviewAssignmentStatus.PENDING,
      ProposalReviewAssignmentStatus.IN_PROGRESS,
      ProposalReviewAssignmentStatus.READY_FOR_RE_REVIEW,
    ]),
    isNull(proposalReviewAssignments.deletedAt),
  );
}

const ownerUsers = aliasedTable(users, 'owner_users');
const ownerAuthUsers = aliasedTable(authUsers, 'owner_auth_users');
const pseudonymUsers = aliasedTable(users, 'pseudonym_users');

export function buildPhaseReviewerRollup({
  processInstanceId,
  scopeProfileId,
  phaseId,
  eligibleProfileIds = [],
}: {
  processInstanceId: string;
  scopeProfileId: string;
  phaseId: string;
  /** Reviewers to list even without an assignment in the phase. */
  eligibleProfileIds?: ReadonlyArray<string>;
}) {
  const assignedCount = sql`count(${proposalReviewAssignments.id})`;
  const submittedCount = sql`count(*) filter (where ${proposalReviewAssignments.status} = ${ProposalReviewAssignmentStatus.COMPLETED})`;
  const draftCount = sql`count(*) filter (where ${proposalReviews.state} = ${ProposalReviewState.DRAFT})`;
  const remainingCount = sql`count(*) filter (where ${openAssignmentFilter()})`;
  // The set each reviewer's own list draws from, so the rows match it.
  const eligibleAssignments = eligibleAssignmentPredicate(
    proposalReviewAssignments,
    {
      processInstanceId,
      phaseId,
    },
  );

  const account = db
    .select({ email: ownerAuthUsers.email, phone: ownerAuthUsers.phone })
    .from(ownerUsers)
    .innerJoin(ownerAuthUsers, eq(ownerAuthUsers.id, ownerUsers.authUserId))
    .where(eq(ownerUsers.profileId, profiles.id))
    .orderBy(asc(ownerUsers.createdAt), asc(ownerUsers.id))
    .limit(1)
    .as('account');

  const pseudonym = db
    .select({ number: processPseudonyms.number })
    .from(processPseudonyms)
    .innerJoin(
      pseudonymUsers,
      eq(pseudonymUsers.authUserId, processPseudonyms.authUserId),
    )
    .where(
      and(
        eq(pseudonymUsers.profileId, profiles.id),
        eq(processPseudonyms.profileId, scopeProfileId),
        eq(processPseudonyms.isAnonymous, true),
      ),
    )
    .limit(1)
    .as('pseudonym');
  const isNamed = sql`${pseudonym.number} is null`;

  // An anonymous reviewer is filtered, sorted and paged by what admins see.
  return (
    db
      .select({
        id: sql<string>`case when ${isNamed} then ${profiles.id} else ${pseudonymousProfileIdSql(scopeProfileId, pseudonym.number)} end`.as(
          'id',
        ),
        name: sql<string>`case when ${isNamed} then ${profiles.name} else '' end`.as(
          'name',
        ),
        slug: sql<string>`case when ${isNamed} then ${profiles.slug} else '' end`.as(
          'slug',
        ),
        avatarImageId: sql<
          string | null
        >`case when ${isNamed} then ${profiles.avatarImageId} end`.as(
          'avatar_image_id',
        ),
        participantNumber: pseudonym.number,
        authEmail: sql<
          string | null
        >`case when ${isNamed} then ${account.email} end`.as('auth_email'),
        authPhone: sql<
          string | null
        >`case when ${isNamed} then ${account.phone} end`.as('auth_phone'),
        assignedCount: sql<number>`(${assignedCount})::int`
          .mapWith(Number)
          .as('assigned_count'),
        submittedCount: sql<number>`(${submittedCount})::int`
          .mapWith(Number)
          .as('submitted_count'),
        draftCount: sql<number>`(${draftCount})::int`
          .mapWith(Number)
          .as('draft_count'),
        remainingCount: sql<number>`(${remainingCount})::int`
          .mapWith(Number)
          .as('remaining_count'),
        status: sql<ReviewerStatus>`case
        when ${assignedCount} = 0 then 'none'
        when ${submittedCount} = 0 and ${draftCount} = 0 then ${ProposalReviewAssignmentStatus.PENDING}
        when ${submittedCount} < ${assignedCount} then ${ProposalReviewAssignmentStatus.IN_PROGRESS}
        else ${ProposalReviewAssignmentStatus.COMPLETED}
      end`.as('status'),
        lastSubmittedAt: sql<
          string | null
        >`max(${proposalReviews.submittedAt}) filter (where ${proposalReviews.state} = ${ProposalReviewState.SUBMITTED})`.as(
          'last_submitted_at',
        ),
        completionRatio: completionRatio({
          submitted: submittedCount,
          assigned: assignedCount,
        }).as('completion_ratio'),
      })
      .from(profiles)
      .leftJoinLateral(account, sql`true`)
      .leftJoinLateral(pseudonym, sql`true`)
      // The phase filters stay in the join condition: as WHERE predicates they
      // would turn this left join into an inner one and drop idle reviewers.
      .leftJoin(
        proposalReviewAssignments,
        and(
          eq(proposalReviewAssignments.reviewerProfileId, profiles.id),
          eligibleAssignments,
        ),
      )
      .leftJoin(
        proposalReviews,
        eq(proposalReviews.assignmentId, proposalReviewAssignments.id),
      )
      // Eligible reviewers, plus anyone who holds an assignment in this phase
      // but is no longer eligible (e.g. a removed member).
      .where(
        or(
          eligibleProfileIds.length > 0
            ? inArray(profiles.id, [...eligibleProfileIds])
            : undefined,
          exists(
            db
              .select({ one: sql`1` })
              .from(proposalReviewAssignments)
              .where(
                and(
                  eq(proposalReviewAssignments.reviewerProfileId, profiles.id),
                  eligibleAssignments,
                ),
              ),
          ),
        ),
      )
      // `profiles.id` is the primary key, so Postgres lets the other profile
      // columns through without listing them here.
      .groupBy(profiles.id, account.email, account.phone, pseudonym.number)
      .as('rollup')
  );
}

export function toEligibleReviewer(
  row: Omit<EligibleReviewerSchema, 'contact' | 'participantNumber'> & {
    participantNumber: number | null;
    authEmail: string | null;
    authPhone: string | null;
  },
): EligibleReviewerSchema {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    avatarImageId: row.avatarImageId,
    contact: toAccountContact({ email: row.authEmail, phone: row.authPhone }),
    ...(row.participantNumber !== null && {
      participantNumber: row.participantNumber,
    }),
  };
}

export function getPhaseReviewerFilters({
  rollup,
  search,
  status,
}: {
  rollup: PhaseReviewerRollup;
  search: string | undefined;
  status: ReviewerStatus | undefined;
}): SQL | undefined {
  return and(
    status ? eq(rollup.status, status) : undefined,
    ...splitSearchWords(search).map((word) => {
      const pattern = `%${escapeLikePattern(word)}%`;
      return or(
        ilike(rollup.name, pattern),
        ilike(rollup.authEmail, pattern),
        ilike(sql`'+' || ${rollup.authPhone}`, pattern),
      );
    }),
  );
}

export function completionRatio({
  submitted,
  assigned,
}: {
  submitted: SQLWrapper;
  assigned: SQLWrapper;
}): SQL<string | null> {
  return sql`(${submitted})::numeric / nullif(${assigned}, 0)`;
}
