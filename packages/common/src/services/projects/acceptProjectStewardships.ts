import { and, db, eq, inArray, isNull, sql } from '@op/db/client';
import { profileStewards } from '@op/db/schema';
import { Events } from '@op/events';
import type { User } from '@op/supabase/lib';

import { NotFoundError } from '../../utils';
import { getCurrentProfileId } from '../access';
import { assertOrgAccess } from '../assert';
import { resolveActionNotifications } from '../notifications/resolveActionNotifications';
import { writeOutboxEvent } from '../notifications/writeOutboxEvent';
import {
  STEWARDSHIP_PERMISSIONS,
  assertStewardOrganizations,
} from './projectAuth';
import { type ProjectSteward, getProjectStewards } from './projectRead';
import type { ProjectStewardsInput } from './schemas';
import { isLiveStewardLink, liveStewardLinkFilter } from './stewardLinks';

type AcceptedProjectStewardships = {
  id: string;
  profileId: string;
  stewards: ProjectSteward[];
  /** The links that were pending and are accepted now. */
  acceptedStewardProfileIds: string[];
};

/**
 * Accepts pending steward links for organizations. The caller needs
 * `profile: CREATE` in each organization. A link that is accepted already
 * stays as it is.
 */
export const acceptProjectStewardships = async ({
  user,
  projectId,
  stewardProfileIds,
}: ProjectStewardsInput & {
  user: User;
}): Promise<AcceptedProjectStewardships> => {
  const uniqueStewardProfileIds = [...new Set(stewardProfileIds)];

  const organizations = await assertStewardOrganizations({
    stewardProfileIds: uniqueStewardProfileIds,
  });

  await Promise.all(
    organizations.map(({ id }) =>
      assertOrgAccess({
        user,
        organizationId: id,
        permissions: STEWARDSHIP_PERMISSIONS,
      }),
    ),
  );

  const acceptedByProfileId = await getCurrentProfileId(user.id);

  const project = await db.query.projects.findFirst({
    where: { id: projectId },
    columns: { id: true, profileId: true },
  });

  if (!project) {
    throw new NotFoundError('Project', projectId);
  }

  return db.transaction(async (tx) => {
    const links = await tx.query.profileStewards.findMany({
      where: {
        profileId: project.profileId,
        stewardProfileId: { in: uniqueStewardProfileIds },
        ...liveStewardLinkFilter,
      },
      columns: { stewardProfileId: true },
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

    const accepted = await tx
      .update(profileStewards)
      .set({ acceptedAt: sql`now()`, acceptedByProfileId })
      .where(
        and(
          eq(profileStewards.profileId, project.profileId),
          inArray(profileStewards.stewardProfileId, uniqueStewardProfileIds),
          isNull(profileStewards.acceptedAt),
          isLiveStewardLink(profileStewards),
        ),
      )
      .returning({
        id: profileStewards.id,
        stewardProfileId: profileStewards.stewardProfileId,
      });

    await resolveActionNotifications({
      db: tx,
      verb: Events.projectStewardAsked.name,
      targetId: project.profileId,
      objectIds: accepted.map(({ stewardProfileId }) => stewardProfileId),
    });

    for (const { id, stewardProfileId } of accepted) {
      await writeOutboxEvent({
        eventName: Events.projectStewardAccepted.name,
        payload: {
          stewardLinkId: id,
          projectProfileId: project.profileId,
          stewardProfileId,
          actorAuthUserId: user.id,
        },
        db: tx,
      });
    }

    return {
      ...project,
      stewards: await getProjectStewards({
        db: tx,
        profileId: project.profileId,
      }),
      acceptedStewardProfileIds: accepted.map(
        ({ stewardProfileId }) => stewardProfileId,
      ),
    };
  });
};
