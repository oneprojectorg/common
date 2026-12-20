import { and, db, eq, inArray, sql } from '@op/db/client';
import { profileStewards } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { checkPermission, permission } from 'access-zones';

import { NotFoundError, UnauthorizedError, ValidationError } from '../../utils';
import { getCurrentProfileId } from '../access';
import { lockProject } from './lockProject';
import { canActForStewardOrganization, getProjectAccess } from './projectAuth';
import { type ProjectSteward, getProjectStewards } from './projectRead';
import type { ProjectStewardsInput } from './schemas';
import { isLiveStewardLink, liveStewardLinkFilter } from './stewardLinks';

type RemovedProjectStewards = {
  id: string;
  profileId: string;
  stewards: ProjectSteward[];
  removedStewardProfileIds: string[];
};

/**
 * Removes steward links, accepted or pending. A project Admin removes any
 * link. A person who may act for an organization removes its link, which
 * declines the ask or leaves the project. If one link is refused, nothing is
 * removed. A project keeps at least one accepted steward. A removed link
 * stays as history and grants nothing (ADR 0027).
 */
export const removeProjectStewards = async ({
  user,
  projectId,
  stewardProfileIds,
}: ProjectStewardsInput & { user: User }): Promise<RemovedProjectStewards> => {
  const uniqueStewardProfileIds = [...new Set(stewardProfileIds)];

  const [{ project, roles }, actorProfileId] = await Promise.all([
    getProjectAccess({ user, projectId }),
    getCurrentProfileId(user.id),
  ]);

  if (!checkPermission({ profile: permission.ADMIN }, roles)) {
    await assertActsForEachOrganization({
      user,
      stewardProfileIds: uniqueStewardProfileIds,
    });
  }

  return db.transaction(async (tx) => {
    await lockProject({ tx, projectId });

    const links = await tx.query.profileStewards.findMany({
      where: { profileId: project.profileId, ...liveStewardLinkFilter },
      columns: { stewardProfileId: true, acceptedAt: true },
    });
    const linkedProfileIds = new Set(
      links.map(({ stewardProfileId }) => stewardProfileId),
    );
    const missingProfileId = uniqueStewardProfileIds.find(
      (profileId) => !linkedProfileIds.has(profileId),
    );

    if (missingProfileId) {
      throw new NotFoundError('Steward', missingProfileId);
    }

    const removedProfileIds = new Set(uniqueStewardProfileIds);
    const hasAcceptedStewardLeft = links.some(
      ({ stewardProfileId, acceptedAt }) =>
        acceptedAt !== null && !removedProfileIds.has(stewardProfileId),
    );

    if (!hasAcceptedStewardLeft) {
      throw new ValidationError('A project needs at least one steward', {
        stewardProfileIds: 'The last steward cannot be removed',
      });
    }

    await tx
      .update(profileStewards)
      .set({ deletedAt: sql`now()`, deletedByProfileId: actorProfileId })
      .where(
        and(
          eq(profileStewards.profileId, project.profileId),
          inArray(profileStewards.stewardProfileId, uniqueStewardProfileIds),
          isLiveStewardLink(profileStewards),
        ),
      );

    return {
      ...project,
      stewards: await getProjectStewards({
        db: tx,
        profileId: project.profileId,
      }),
      removedStewardProfileIds: uniqueStewardProfileIds,
    };
  });
};

/** Refuses unless the caller may act for the organization of each profile. */
const assertActsForEachOrganization = async ({
  user,
  stewardProfileIds,
}: {
  user: User;
  stewardProfileIds: string[];
}): Promise<void> => {
  const organizations = await db.query.organizations.findMany({
    where: { profileId: { in: stewardProfileIds } },
    columns: { id: true, profileId: true },
  });

  const permitted = await Promise.all(
    organizations.map(({ id }) =>
      canActForStewardOrganization({ user, organizationId: id }),
    ),
  );

  // A profile with no organization counts as refused.
  if (
    organizations.length < stewardProfileIds.length ||
    permitted.includes(false)
  ) {
    throw new UnauthorizedError('Not authorized');
  }
};
