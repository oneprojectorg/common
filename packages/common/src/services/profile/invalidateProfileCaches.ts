import { invalidate } from '@op/cache';
import { and, db, eq, inArray, isNull, ne, or } from '@op/db/client';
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
  const [accountRows, profileMemberRows, organizationRows] = await Promise.all([
    db
      .select({ authUserId: users.authUserId, profileId: users.profileId })
      .from(users)
      .where(
        or(
          eq(users.profileId, profileId),
          eq(users.currentProfileId, profileId),
        ),
      ),
    db
      .select({ authUserId: profileUsers.authUserId })
      .from(profileUsers)
      .where(eq(profileUsers.profileId, profileId)),
    db
      .select({
        id: organizations.id,
        slug: profiles.slug,
        memberAuthUserId: organizationUsers.authUserId,
      })
      .from(organizations)
      .innerJoin(profiles, eq(profiles.id, organizations.profileId))
      .leftJoin(
        organizationUsers,
        eq(organizationUsers.organizationId, organizations.id),
      )
      .where(eq(organizations.profileId, profileId)),
  ]);

  const ownerAuthUserIds = accountRows
    .filter((row) => row.profileId === profileId)
    .map((row) => row.authUserId);

  const submittedInstances =
    ownerAuthUserIds.length > 0
      ? await db
          .selectDistinct({ id: proposals.processInstanceId })
          .from(proposals)
          .innerJoin(
            profileUsers,
            eq(profileUsers.profileId, proposals.profileId),
          )
          .where(
            and(
              inArray(profileUsers.authUserId, ownerAuthUserIds),
              ne(proposals.status, ProposalStatus.DRAFT),
              eq(proposals.visibility, Visibility.VISIBLE),
              isNull(proposals.deletedAt),
            ),
          )
      : [];

  const accountAuthUserIds = new Set<string>();
  for (const row of [...accountRows, ...profileMemberRows]) {
    accountAuthUserIds.add(row.authUserId);
  }
  const organizationKeys = new Set<string>();
  for (const row of organizationRows) {
    organizationKeys.add(row.id);
    organizationKeys.add(row.slug);
    if (row.memberAuthUserId) {
      accountAuthUserIds.add(row.memberAuthUserId);
    }
  }

  await Promise.all([
    ...[...accountAuthUserIds].map((authUserId) =>
      invalidate({ type: 'user', params: [authUserId] }),
    ),
    ...[...organizationKeys].map((key) =>
      invalidate({ type: 'organization', params: [key] }),
    ),
    ...submittedInstances.map((instance) =>
      invalidateDecisionInstance(instance.id),
    ),
  ]);
};
