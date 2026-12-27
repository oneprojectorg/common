import { type TransactionType, eq, sql } from '@op/db/client';
import { projects } from '@op/db/schema';
import type { Cadence } from '@op/types/cadence';

import { getNextCadenceDate } from '../cadence';
import { projectLastUpdatedAt } from './listProjects';
import { getUtcDay, resolveProjectUpdateDueOn } from './utils';

/**
 * Moves the project's next update due to one cadence after today, for an
 * update posted today, inside the post's transaction. A project that owes no
 * update keeps owing none.
 */
export const advanceProjectUpdateDue = async ({
  tx,
  projectProfileId,
}: {
  tx: TransactionType;
  projectProfileId: string;
}): Promise<void> => {
  // Locks the row, so a status change waits for the post.
  const [project] = await tx
    .select({
      id: projects.id,
      updateCadence: projects.updateCadence,
      nextUpdateDueOn: projects.nextUpdateDueOn,
    })
    .from(projects)
    .where(eq(projects.profileId, projectProfileId))
    .for('update');

  if (!project?.updateCadence || !project.nextUpdateDueOn) {
    return;
  }

  await tx
    .update(projects)
    .set({
      nextUpdateDueOn: getNextCadenceDate({
        cadence: project.updateCadence,
        after: getUtcDay(new Date()),
      }),
    })
    .where(eq(projects.id, project.id));
};

/**
 * The next update the cadence asks for: one cadence after the project's last
 * update, or after the day it was created when it has none, and never before
 * today. Null for no set cadence.
 */
export const getProjectUpdateDueOn = async ({
  tx,
  projectId,
  updateCadence,
}: {
  tx: TransactionType;
  projectId: string;
  updateCadence: Cadence | null;
}): Promise<string | null> => {
  if (!updateCadence) {
    return null;
  }

  const [project] = await tx
    .select({
      lastUpdatedOn: sql<string>`((coalesce(${projectLastUpdatedAt(projects.profileId)}, ${projects.createdAt}) AT TIME ZONE 'utc')::date)::text`,
    })
    .from(projects)
    .where(eq(projects.id, projectId));

  return project
    ? resolveProjectUpdateDueOn({
        cadence: updateCadence,
        lastUpdatedOn: project.lastUpdatedOn,
        today: getUtcDay(new Date()),
      })
    : null;
};

/**
 * Clears the next update due when a status change ends the updates a project
 * owes (done, dropped, archived), and asks again when one brings them back.
 * Call it under the project's lock, in the change's transaction.
 */
export const writeUpdateDueAfterStatusChange = async ({
  tx,
  projectId,
  wasOwingUpdates,
  isOwingUpdates,
}: {
  tx: TransactionType;
  projectId: string;
  wasOwingUpdates: boolean;
  isOwingUpdates: boolean;
}): Promise<void> => {
  if (wasOwingUpdates === isOwingUpdates) {
    return;
  }

  let nextUpdateDueOn: string | null = null;

  if (isOwingUpdates) {
    const project = await tx.query.projects.findFirst({
      where: { id: projectId },
      columns: { updateCadence: true },
    });
    nextUpdateDueOn = await getProjectUpdateDueOn({
      tx,
      projectId,
      updateCadence: project?.updateCadence ?? null,
    });
  }

  await tx
    .update(projects)
    .set({ nextUpdateDueOn })
    .where(eq(projects.id, projectId));
};
