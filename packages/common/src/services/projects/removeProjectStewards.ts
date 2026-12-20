import { and, db, eq, inArray, sql } from '@op/db/client';
import { profileStewards } from '@op/db/schema';
import { Events } from '@op/events';
import type { User } from '@op/supabase/lib';
import { checkPermission, permission } from 'access-zones';

import { NotFoundError, UnauthorizedError, ValidationError } from '../../utils';
import { getCurrentProfileId } from '../access';
import { resolveActionNotifications } from '../notifications/resolveActionNotifications';
import { writeOutboxEvent } from '../notifications/writeOutboxEvent';
import { lockProject } from './lockProject';
import { getActingForStewardProfileIds, getProjectAccess } from './projectAuth';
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

  const [{ project, roles }, actorProfileId, organizations] = await Promise.all(
    [
      getProjectAccess({ user, projectId }),
      getCurrentProfileId(user.id),
      db.query.organizations.findMany({
        where: { profileId: { in: uniqueStewardProfileIds } },
        columns: { id: true, profileId: true },
      }),
    ],
  );
  const actingForProfileIds = await getActingForStewardProfileIds({
    user,
    organizations,
  });

  // A profile with no organization counts as refused.
  if (
    !checkPermission({ profile: permission.ADMIN }, roles) &&
    uniqueStewardProfileIds.some(
      (profileId) => !actingForProfileIds.has(profileId),
    )
  ) {
    throw new UnauthorizedError('Not authorized');
  }

  return db.transaction(async (tx) => {
    await lockProject({ tx, projectId });

    const links = await tx.query.profileStewards.findMany({
      where: { profileId: project.profileId, ...liveStewardLinkFilter },
      columns: { id: true, stewardProfileId: true, acceptedAt: true },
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

    // A declined or withdrawn ask needs no more action from its recipients.
    await resolveActionNotifications({
      db: tx,
      verb: Events.projectStewardAsked.name,
      targetId: project.profileId,
      objectIds: links
        .filter(
          ({ stewardProfileId, acceptedAt }) =>
            acceptedAt === null && removedProfileIds.has(stewardProfileId),
        )
        .map(({ stewardProfileId }) => stewardProfileId),
    });

    // A pending link removed by its own organization is a decline. Its
    // withdrawal by the asking side, and the removal of an accepted steward,
    // notify nobody.
    const declinedLinks = links.filter(
      ({ stewardProfileId, acceptedAt }) =>
        acceptedAt === null &&
        removedProfileIds.has(stewardProfileId) &&
        actingForProfileIds.has(stewardProfileId),
    );

    for (const { id, stewardProfileId } of declinedLinks) {
      await writeOutboxEvent({
        eventName: Events.projectStewardDeclined.name,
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
      removedStewardProfileIds: uniqueStewardProfileIds,
    };
  });
};
