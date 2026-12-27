import { db, eq } from '@op/db/client';
import { projects } from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import { CommonError } from '../../utils';
import { invalidateProfileCaches } from '../profile/invalidateProfileCaches';
import { lockProject } from './lockProject';
import { assertCanSetProjectUpdateCadence } from './projectAuth';
import { type Project, getProjectRow } from './projectRead';
import { getProjectUpdateDueOn } from './projectUpdateDue';
import type { SetProjectUpdateCadenceInput } from './schemas';
import { isProjectOwingUpdates, toStoredUpdateCadence } from './utils';

/**
 * Sets how often the stewards post an update, and the update it asks for:
 * one cadence after the last update, or after the project was created, or
 * one cadence after today when that date is already past. A project that is done, dropped or archived keeps
 * the cadence but owes no update. Null clears both.
 */
export const setProjectUpdateCadence = async ({
  user,
  projectId,
  updateCadence: requestedUpdateCadence,
}: SetProjectUpdateCadenceInput & { user: User }): Promise<Project> => {
  const { profileId } = await assertCanSetProjectUpdateCadence({
    user,
    projectId,
  });

  const project = await db.transaction(async (tx) => {
    // A status change in between decides whether the project owes updates.
    await lockProject({ tx, projectId });
    const current = await getProjectRow({ db: tx, where: { id: projectId } });

    if (!current) {
      throw new CommonError('Failed to set the update cadence');
    }

    const updateCadence = toStoredUpdateCadence(requestedUpdateCadence);

    await tx
      .update(projects)
      .set({
        updateCadence,
        nextUpdateDueOn: isProjectOwingUpdates(current.status.kind)
          ? await getProjectUpdateDueOn({ tx, projectId, updateCadence })
          : null,
      })
      .where(eq(projects.id, projectId));

    return getProjectRow({ db: tx, where: { id: projectId } });
  });

  if (!project) {
    throw new CommonError('Failed to set the update cadence');
  }

  await invalidateProfileCaches({ profileId });

  return project;
};
