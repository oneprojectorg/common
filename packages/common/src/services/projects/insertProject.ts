import { type TransactionType, sql } from '@op/db/client';
import { EntityType, profileStewards, profiles, projects } from '@op/db/schema';

import { CommonError, ValidationError } from '../../utils';
import { getNextCadenceDate } from '../cadence';
import type { LocationData } from '../decision/proposalDataSchema';
import { syncProfileLocation } from '../profile/syncProfileLocation';
import { generateUniqueProfileSlug } from '../profile/utils';
import { type Project, getProjectRow } from './projectRead';
import type { ProjectUpdateCadenceInput } from './schemas';
import {
  getUtcDay,
  projectFallbackPlaceId,
  toStoredUpdateCadence,
} from './utils';

/**
 * Writes a new project with its profile, its steward links and its location,
 * inside the caller's transaction. The caller asserts access, so each steward
 * link is accepted at once. Nobody becomes a member of the project's profile:
 * the members of the steward organizations act on it (ADR 0027). Without
 * `processInstanceId` the project starts from scratch.
 *
 * @param stewardProfileIds - The profiles of the organizations that steward
 *   the project. At least one; a repeated id is written once.
 * @param createdByProfileId - The acting profile of the person who creates
 *   the project. A record only; omit when no person acts.
 * @param updateCadence - How often the stewards post an update. Omit for no
 *   set cadence.
 */
export const insertProject = async ({
  tx,
  stewardProfileIds,
  name,
  description,
  website,
  location,
  processInstanceId,
  createdByProfileId,
  updateCadence: requestedUpdateCadence = null,
}: {
  tx: TransactionType;
  stewardProfileIds: string[];
  name: string;
  description?: string;
  website?: string;
  location?: LocationData | null;
  processInstanceId?: string;
  createdByProfileId?: string;
  updateCadence?: ProjectUpdateCadenceInput;
}): Promise<Project> => {
  const uniqueStewardProfileIds = [...new Set(stewardProfileIds)];

  if (uniqueStewardProfileIds.length === 0) {
    throw new ValidationError('A project needs at least one steward');
  }

  const slug = await generateUniqueProfileSlug({ name, db: tx });

  const [profile] = await tx
    .insert(profiles)
    .values({
      type: EntityType.PROJECT,
      name,
      slug,
      bio: description,
      website,
    })
    .returning({ id: profiles.id });

  if (!profile) {
    throw new CommonError('Failed to create project profile');
  }

  const updateCadence = toStoredUpdateCadence(requestedUpdateCadence);

  // A new project is in its first phase, which owes updates from today.
  const [project] = await tx
    .insert(projects)
    .values({
      profileId: profile.id,
      processInstanceId,
      createdByProfileId,
      updateCadence,
      nextUpdateDueOn: updateCadence
        ? getNextCadenceDate({
            cadence: updateCadence,
            after: getUtcDay(new Date()),
          })
        : null,
    })
    .returning({ id: projects.id });

  if (!project) {
    throw new CommonError('Failed to create project');
  }

  await tx.insert(profileStewards).values(
    uniqueStewardProfileIds.map((stewardProfileId) => ({
      profileId: profile.id,
      stewardProfileId,
      acceptedAt: sql`now()`,
      createdByProfileId,
      acceptedByProfileId: createdByProfileId,
    })),
  );

  if (location) {
    await syncProfileLocation({
      tx,
      profileId: profile.id,
      location,
      fallbackPlaceId: projectFallbackPlaceId(profile.id),
    });
  }

  const created = await getProjectRow({ db: tx, where: { id: project.id } });

  if (!created) {
    throw new CommonError('Failed to create project');
  }

  return created;
};
