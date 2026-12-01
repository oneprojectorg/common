import { invalidateMultiple } from '@op/cache';
import { and, db, eq, isNull, ne, or } from '@op/db/client';
import {
  ProposalStatus,
  Visibility,
  organizationUsers,
  organizations,
  processInstances,
  profileUsers,
  profiles,
  proposals,
  users,
} from '@op/db/schema';
import { logger } from '@op/logging';
import pMap from 'p-map';

import { invalidateProfileUserCacheForProfile } from '../access/permissions';
import { invalidateDecisionInstance } from '../decision/decisionCache';

const DECISION_INVALIDATION_CONCURRENCY = 5;

/**
 * Drops every cached copy of a profile's name and images: the account of each
 * user whose cached account embeds it, the organization it belongs to, the
 * decisions it owns or stewards, and the submitter face-pile of every decision
 * its owner submitted a proposal to. Runs after the write has committed, so a
 * failure is logged rather than thrown.
 */
export const invalidateProfileCaches = async ({
  profileId,
}: {
  profileId: string;
}): Promise<void> => {
  try {
    await invalidateAllCopies(profileId);
  } catch (error) {
    logger.error('Failed to invalidate profile caches', { error, profileId });
  }
};

const invalidateAllCopies = async (profileId: string) => {
  const [
    accountRows,
    organizationRows,
    organizationMemberRows,
    lastOrganizationUserRows,
    ledInstances,
    submittedInstances,
  ] = await Promise.all([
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
      .select({ authUserId: users.authUserId })
      .from(users)
      .innerJoin(organizations, eq(organizations.id, users.lastOrgId))
      .where(eq(organizations.profileId, profileId)),
    db
      .select({ id: processInstances.id })
      .from(processInstances)
      .where(
        or(
          eq(processInstances.ownerProfileId, profileId),
          eq(processInstances.stewardProfileId, profileId),
        ),
      ),
    db
      .selectDistinct({ id: proposals.processInstanceId })
      .from(proposals)
      .innerJoin(profileUsers, eq(profileUsers.profileId, proposals.profileId))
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
    [
      ...accountRows,
      ...organizationMemberRows,
      ...lastOrganizationUserRows,
    ].map((row) => row.authUserId),
  );
  const instanceIds = new Set(
    [...ledInstances, ...submittedInstances].map((instance) => instance.id),
  );

  await Promise.all([
    invalidateMultiple({
      type: 'user',
      paramsList: [...accountAuthUserIds].map((authUserId) => [authUserId]),
    }),
    invalidateMultiple({
      type: 'organization',
      paramsList: organizationRows.flatMap((organization) => [
        [organization.id],
        [organization.slug],
      ]),
    }),
    invalidateProfileUserCacheForProfile(profileId),
    pMap(instanceIds, (instanceId) => invalidateDecisionInstance(instanceId), {
      concurrency: DECISION_INVALIDATION_CONCURRENCY,
    }),
  ]);
};
