import { db, sql } from '@op/db/client';
import { profileStewards } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { ValidationError } from '../../utils';
import { lockProject } from './lockProject';
import {
  assertProjectAccess,
  assertStewardOrganizations,
  canActForStewardOrganization,
} from './projectAuth';
import { type ProjectSteward, getProjectStewards } from './projectRead';
import {
  PROJECT_STEWARDS_MAX_COUNT,
  type ProjectStewardsInput,
} from './schemas';

type AddedProjectStewards = {
  id: string;
  profileId: string;
  stewards: ProjectSteward[];
  /** The organizations that got a new link, accepted or pending. */
  addedStewardProfileIds: string[];
  /** The new links that wait for the organization to accept. */
  pendingStewardProfileIds: string[];
};

/**
 * Asks organizations to steward a project. The caller needs `profile: ADMIN`
 * on the project. A new link is accepted at once when the caller may act for
 * the organization, else it is pending. A link that exists stays as it is.
 */
export const addProjectStewards = async ({
  user,
  projectId,
  stewardProfileIds,
}: ProjectStewardsInput & { user: User }): Promise<AddedProjectStewards> => {
  const uniqueStewardProfileIds = [...new Set(stewardProfileIds)];

  const project = await assertProjectAccess({
    user,
    projectId,
    permissions: { profile: permission.ADMIN },
  });

  const organizations = await assertStewardOrganizations({
    stewardProfileIds: uniqueStewardProfileIds,
  });

  const actingForProfileIds = new Set(
    (
      await Promise.all(
        organizations.map(async ({ id, profileId }) =>
          (await canActForStewardOrganization({ user, organizationId: id }))
            ? [profileId]
            : [],
        ),
      )
    ).flat(),
  );

  return db.transaction(async (tx) => {
    await lockProject({ tx, projectId });

    const links = await tx.query.profileStewards.findMany({
      where: { profileId: project.profileId },
      columns: { stewardProfileId: true },
    });
    const linkedProfileIds = new Set(
      links.map(({ stewardProfileId }) => stewardProfileId),
    );
    const addedStewardProfileIds = uniqueStewardProfileIds.filter(
      (profileId) => !linkedProfileIds.has(profileId),
    );

    if (
      linkedProfileIds.size + addedStewardProfileIds.length >
      PROJECT_STEWARDS_MAX_COUNT
    ) {
      throw new ValidationError(
        `A project can have at most ${PROJECT_STEWARDS_MAX_COUNT} stewards`,
        { stewardProfileIds: 'Too many stewards' },
      );
    }

    if (addedStewardProfileIds.length > 0) {
      await tx.insert(profileStewards).values(
        addedStewardProfileIds.map((stewardProfileId) => ({
          profileId: project.profileId,
          stewardProfileId,
          acceptedAt: actingForProfileIds.has(stewardProfileId)
            ? sql`now()`
            : null,
        })),
      );
    }

    return {
      ...project,
      stewards: await getProjectStewards({
        db: tx,
        profileId: project.profileId,
      }),
      addedStewardProfileIds,
      pendingStewardProfileIds: addedStewardProfileIds.filter(
        (profileId) => !actingForProfileIds.has(profileId),
      ),
    };
  });
};
