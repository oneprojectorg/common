import { invalidateMultiple } from '@op/cache';
import { and, db, eq, inArray, isNull, ne, or } from '@op/db/client';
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
import {
  invalidateDecisionInstance,
  invalidateProposalSubmitters,
} from '../decision/decisionCache';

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
          inArray(
            users.lastOrgId,
            db
              .select({ id: organizations.id })
              .from(organizations)
              .where(eq(organizations.profileId, profileId)),
          ),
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
  ]);

  const rows = collectLookupRows({ lookups, profileId });
  const authUserIds = new Set(rows.map((row) => row.authUserId));

  await invalidateMultiple({
    type: 'user',
    paramsList: [...authUserIds].map((authUserId) => [authUserId]),
  });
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

  const [ownedLookup, submittedLookup] = lookups;
  const ownedIds = new Set(
    collectLookupRows({ lookups: [ownedLookup], profileId }).map(
      (instance) => instance.id,
    ),
  );
  const submittedIds = collectLookupRows({
    lookups: [submittedLookup],
    profileId,
  })
    .map((instance) => instance.id)
    .filter((instanceId) => !ownedIds.has(instanceId));

  await pMap(
    [
      ...[...ownedIds].map(
        (instanceId) => () => invalidateDecisionInstance(instanceId),
      ),
      ...submittedIds.map(
        (instanceId) => () => invalidateProposalSubmitters(instanceId),
      ),
    ],
    (invalidateInstance) => invalidateInstance(),
    {
      concurrency: DECISION_INVALIDATION_CONCURRENCY,
      stopOnError: false,
    },
  );
};

const collectLookupRows = <Row>({
  lookups,
  profileId,
}: {
  lookups: PromiseSettledResult<Row[]>[];
  profileId: string;
}): Row[] =>
  lookups.flatMap((lookup) => {
    if (lookup.status === 'fulfilled') {
      return lookup.value;
    }
    logger.error('Failed to look up cached copies of a profile', {
      error: lookup.reason,
      profileId,
    });
    return [];
  });
