import { invalidate } from '@op/cache';
import {
  type TransactionType,
  and,
  count,
  db,
  eq,
  isNotNull,
  ne,
  notExists,
} from '@op/db/client';
import { profileStewards, profiles, projects } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';
import { alias } from 'drizzle-orm/pg-core';

import { ConflictError, NotFoundError } from '../../utils';
import { getOrgAccessUser, orgUserCacheKey } from '../access';
import { assertOrgAccess } from '../assert';
import { isLiveStewardLink } from '../projects/stewardLinks';

export async function deleteOrganization({
  organizationProfileId,
  user,
}: {
  organizationProfileId: string;
  user: User;
}) {
  // First, find the organization by its profile ID to get the organization ID
  const organization = await db.query.organizations.findFirst({
    where: { profileId: organizationProfileId },
  });

  if (!organization) {
    throw new NotFoundError('Organization', organizationProfileId);
  }

  // Assert the user has admin DELETE permissions on the organization
  await assertOrgAccess({
    user,
    organizationId: organization.id,
    permissions: { profile: permission.DELETE },
  });

  // Delete the organization profile
  // The cascade delete will handle removing org data
  const deletedOrganization = await db.transaction(async (tx) => {
    const soleStewardProjectCount = await countSoleStewardProjects({
      tx,
      stewardProfileId: organizationProfileId,
    });

    if (soleStewardProjectCount > 0) {
      throw new ConflictError(
        'The organization is the only steward of a project',
        { soleStewardProjectCount },
      );
    }

    const [deleted] = await tx
      .delete(profiles)
      .where(eq(profiles.id, organizationProfileId))
      .returning();

    return deleted;
  });

  if (!deletedOrganization) {
    throw new NotFoundError('Organization', organizationProfileId);
  }

  // Invalidate caches for the deleted organization
  invalidate({ type: 'organization', params: [organizationProfileId] });
  invalidate({ type: 'organization', params: [deletedOrganization.slug] });
  invalidate({
    type: 'orgUser',
    params: orgUserCacheKey({ user, organizationId: organization.id }),
  });
  getOrgAccessUser.invalidate({ user, organizationId: organization.id });

  return { deletedId: organizationProfileId };
}

/**
 * The projects whose only accepted steward is this organization. A pending
 * link, or one next to another accepted steward, does not count (ADR 0027).
 */
const countSoleStewardProjects = async ({
  tx,
  stewardProfileId,
}: {
  tx: TransactionType;
  stewardProfileId: string;
}) => {
  const otherLink = alias(profileStewards, 'other_steward_link');
  const otherSteward = tx
    .select({ id: otherLink.id })
    .from(otherLink)
    .where(
      and(
        eq(otherLink.profileId, projects.profileId),
        ne(otherLink.stewardProfileId, stewardProfileId),
        isNotNull(otherLink.acceptedAt),
        isLiveStewardLink(otherLink),
      ),
    );

  const [result] = await tx
    .select({ count: count() })
    .from(projects)
    .innerJoin(
      profileStewards,
      and(
        eq(profileStewards.profileId, projects.profileId),
        eq(profileStewards.stewardProfileId, stewardProfileId),
        isNotNull(profileStewards.acceptedAt),
        isLiveStewardLink(profileStewards),
      ),
    )
    .where(notExists(otherSteward));

  return result?.count ?? 0;
};
