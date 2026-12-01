import { invalidateMultiple } from '@op/cache';
import { and, db, eq, isNull, ne, or } from '@op/db/client';
import {
  ProposalStatus,
  Visibility,
  organizationUsers,
  organizations,
  profileUsers,
  profiles,
  proposals,
  users,
} from '@op/db/schema';

import { invalidateProfileUserCacheForProfile } from '../access/permissions';
import { invalidateDecisionInstance } from '../decision/decisionCache';

/**
 * Drops every cached copy of a profile's name and images: the account of each
 * user whose cached account embeds it, the organization it belongs to, and the
 * submitter face-pile of every decision its owner submitted a proposal to.
 */
export const invalidateProfileCaches = async ({
  profileId,
}: {
  profileId: string;
}) => {
  const [accountRows, orgRows, orgMemberRows, submittedInstances] =
    await Promise.all([
      db
        .select({ authUserId: users.authUserId })
        .from(users)
        .where(
          or(
            eq(users.profileId, profileId),
            eq(users.currentProfileId, profileId),
          ),
        ),
      db
        .select({ id: organizations.id, slug: profiles.slug })
        .from(organizations)
        .innerJoin(profiles, eq(profiles.id, organizations.profileId))
        .where(eq(organizations.profileId, profileId)),
      db
        .select({ authUserId: organizationUsers.authUserId })
        .from(organizationUsers)
        .innerJoin(
          organizations,
          eq(organizations.id, organizationUsers.organizationId),
        )
        .where(eq(organizations.profileId, profileId)),
      db
        .selectDistinct({ id: proposals.processInstanceId })
        .from(proposals)
        .innerJoin(
          profileUsers,
          eq(profileUsers.profileId, proposals.profileId),
        )
        .innerJoin(users, eq(users.authUserId, profileUsers.authUserId))
        .where(
          and(
            eq(users.profileId, profileId),
            ne(proposals.status, ProposalStatus.DRAFT),
            eq(proposals.visibility, Visibility.VISIBLE),
            isNull(proposals.deletedAt),
          ),
        ),
    ]);

  const accountAuthUserIds = new Set(
    [...accountRows, ...orgMemberRows].map((row) => row.authUserId),
  );

  await Promise.all([
    invalidateMultiple({
      type: 'user',
      paramsList: [...accountAuthUserIds].map((authUserId) => [authUserId]),
    }),
    invalidateMultiple({
      type: 'organization',
      paramsList: orgRows.flatMap((org) => [[org.id], [org.slug]]),
    }),
    invalidateProfileUserCacheForProfile(profileId),
    ...submittedInstances.map((instance) =>
      invalidateDecisionInstance(instance.id),
    ),
  ]);
};
