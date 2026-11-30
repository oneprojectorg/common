import { type SQL, and, db, eq, inArray, isNull, ne, or } from '@op/db/client';
import {
  ProfileRelationshipType,
  ProposalRelationshipType,
  ProposalStatus,
  Visibility,
  profileRelationships,
  profileUsers,
  proposalRelationships,
  proposals,
} from '@op/db/schema';
import { type NormalizedRole, checkPermission, permission } from 'access-zones';

import { type AccessUser, resolveAccountUserId } from '../access';
import { noActiveModerationFlag } from '../moderation/moderationVisibility';

export type ProposalReadContext = {
  /** `undefined` for a caller with no account of their own. */
  accountUserId: string | undefined;
  /** `{ profile: ADMIN }` on the *decision's* profile. */
  isInstanceAdmin: boolean;
};

/** Builds the context from the roles the caller's access assert returned. */
export const getProposalReadContext = ({
  user,
  decisionRoles,
}: {
  user: AccessUser | undefined;
  decisionRoles: NormalizedRole[];
}): ProposalReadContext => ({
  accountUserId: resolveAccountUserId(user),
  isInstanceAdmin: isDecisionProfileAdmin(decisionRoles),
});

/** `{ profile: ADMIN }` on the decision's profile: the admin who may read every developed entry. */
export const isDecisionProfileAdmin = (
  decisionRoles: NormalizedRole[],
): boolean => checkPermission({ profile: permission.ADMIN }, decisionRoles);

/** Gone for everyone, admins included — no exception reaches these. */
const isPresent = (proposalsTable: typeof proposals): SQL =>
  and(
    isNull(proposalsTable.deletedAt),
    isNull(proposalsTable.moderationDetachedAt),
  )!;

const isUnrestricted = (proposalsTable: typeof proposals): SQL =>
  and(
    ne(proposalsTable.status, ProposalStatus.DRAFT),
    eq(proposalsTable.visibility, Visibility.VISIBLE),
    noActiveModerationFlag('proposal', proposalsTable.id),
  )!;

/** Readable by any caller, so anything derived from it is safe to show anyone. */
export const isReadableByEveryone = (proposalsTable: typeof proposals): SQL =>
  and(isPresent(proposalsTable), isUnrestricted(proposalsTable))!;

/**
 * Members of the proposal's *own* profile: its author plus invited
 * collaborators. Nothing for a caller with no account — public grants belong on
 * the decision's profile and never on an individual proposal's, so the public
 * sentinel could only match if that invariant were already broken.
 */
export const isProposalProfileMember = (
  proposalsTable: typeof proposals,
  accountUserId: string | undefined,
): SQL | undefined =>
  accountUserId === undefined
    ? undefined
    : inArray(
        proposalsTable.profileId,
        db
          .select({ profileId: profileUsers.profileId })
          .from(profileUsers)
          .where(eq(profileUsers.authUserId, accountUserId)),
      );

/**
 * The target of a live `developed` edge: an entry prepared for its source. An
 * admin must see a draft one, or the source looks unprepared and gets a duplicate.
 */
export const isDevelopedEntry = (proposalsTable: typeof proposals): SQL =>
  inArray(
    proposalsTable.id,
    db
      .select({ id: proposalRelationships.targetProposalId })
      .from(proposalRelationships)
      .where(
        and(
          eq(
            proposalRelationships.relationshipType,
            ProposalRelationshipType.DEVELOPED,
          ),
          isNull(proposalRelationships.deletedAt),
        ),
      ),
  );

/**
 * Proposals the profile has liked directly, matching `isLikedByUser` on the
 * card: likes carried over from merged proposals don't count.
 */
export const isLikedByProfile = (
  proposalsTable: typeof proposals,
  profileId: string,
): SQL =>
  inArray(
    proposalsTable.profileId,
    db
      .select({ profileId: profileRelationships.targetProfileId })
      .from(profileRelationships)
      .where(
        and(
          eq(profileRelationships.sourceProfileId, profileId),
          eq(
            profileRelationships.relationshipType,
            ProfileRelationshipType.LIKES,
          ),
        ),
      ),
  );

/**
 * `getProposal`'s gate expressed in SQL. Apply it to *every* row a list
 * returns, including the one the caller named: matching `getProposal` is what
 * stops a proposal an admin can open from 404ing the reads its own page makes.
 *
 * Pass the *aliased* table of the query being built (e.g. the `table` from a
 * relational `RAW` callback) so the subqueries correlate correctly.
 */
export const isProposalReadable = (
  proposalsTable: typeof proposals,
  { accountUserId, isInstanceAdmin }: ProposalReadContext,
): SQL =>
  and(
    isPresent(proposalsTable),
    or(
      // `isUnrestricted` only ever admits non-drafts, so for an admin it costs
      // a visibility check and a moderation subquery to widen nothing. Other
      // drafts stay private to the proposal's own profile.
      isInstanceAdmin
        ? or(
            ne(proposalsTable.status, ProposalStatus.DRAFT),
            isDevelopedEntry(proposalsTable),
          )!
        : isUnrestricted(proposalsTable),
      isProposalProfileMember(proposalsTable, accountUserId),
    )!,
  )!;

export const excludeRejectedUnlessAsked = ({
  proposalsTable,
  status,
}: {
  proposalsTable: typeof proposals;
  status: ProposalStatus | undefined;
}): SQL | undefined =>
  status === undefined
    ? ne(proposalsTable.status, ProposalStatus.REJECTED)
    : undefined;
