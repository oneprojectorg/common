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
 * its owner submitted a proposal to. Runs after the write has committed, so
 * each part is best effort: a failure is logged and the other parts still run.
 */
export const invalidateProfileCaches = async ({
  profileId,
}: {
  profileId: string;
}): Promise<void> => {
  const results = await Promise.allSettled([
    invalidateAccounts(profileId),
    invalidateOrganization(profileId),
    invalidateProfileUserCacheForProfile(profileId),
    invalidateDecisions(profileId),
  ]);

  for (const result of results) {
    if (result.status === 'rejected') {
      logger.error('Failed to invalidate profile caches', {
        error: result.reason,
        profileId,
      });
    }
  }
};

const invalidateAccounts = async (profileId: string): Promise<void> => {
  const lookups = await Promise.allSettled([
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
  ]);

  const { rows, failedLookup } = splitLookups(lookups);
  const authUserIds = new Set(rows.map((row) => row.authUserId));

  await invalidateMultiple({
    type: 'user',
    paramsList: [...authUserIds].map((authUserId) => [authUserId]),
  });

  if (failedLookup) {
    throw failedLookup.reason;
  }
};

const invalidateOrganization = async (profileId: string): Promise<void> => {
  const organizationRows = await db
    .select({ slug: profiles.slug })
    .from(organizations)
    .innerJoin(profiles, eq(profiles.id, organizations.profileId))
    .where(eq(organizations.profileId, profileId));

  await invalidateMultiple({
    type: 'organization',
    paramsList: organizationRows.map((organization) => [organization.slug]),
  });
};

const invalidateDecisions = async (profileId: string): Promise<void> => {
  const lookups = await Promise.allSettled([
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

  const { rows, failedLookup } = splitLookups(lookups);
  const instanceIds = new Set(rows.map((instance) => instance.id));

  await pMap(
    instanceIds,
    (instanceId) => invalidateDecisionInstance(instanceId),
    {
      concurrency: DECISION_INVALIDATION_CONCURRENCY,
      stopOnError: false,
    },
  );

  if (failedLookup) {
    throw failedLookup.reason;
  }
};

const splitLookups = <Row>(lookups: PromiseSettledResult<Row[]>[]) => ({
  rows: lookups.flatMap((lookup) =>
    lookup.status === 'fulfilled' ? lookup.value : [],
  ),
  failedLookup: lookups.find(
    (lookup): lookup is PromiseRejectedResult => lookup.status === 'rejected',
  ),
});
