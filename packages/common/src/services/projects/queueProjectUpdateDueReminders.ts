import { db, sql } from '@op/db/client';
import { Events } from '@op/events';

import { writeOutboxEvent } from '../notifications/writeOutboxEvent';
import { currentProjectStatus } from './projectStatus';
import { PROJECT_STATUS_KINDS_WITHOUT_UPDATES } from './schemas';

/**
 * Writes one `project/update-due` outbox event for each project whose next
 * update is due on `today`, a UTC day. A project that owes no update is left
 * out, and so is one due on another day: a missed day sends no reminder later.
 */
export const queueProjectUpdateDueReminders = async ({
  today,
}: {
  today: string;
}): Promise<{ queued: number }> => {
  const dueProjects = await db.query.projects.findMany({
    where: {
      nextUpdateDueOn: today,
      RAW: (table) =>
        sql`${currentProjectStatus({ profileId: table.profileId, processInstanceId: table.processInstanceId })} ->> 'kind' not in (${sql.join(
          PROJECT_STATUS_KINDS_WITHOUT_UPDATES.map((kind) => sql`${kind}`),
          sql`, `,
        )})`,
    },
    columns: { id: true },
  });

  await db.transaction(async (tx) => {
    for (const { id } of dueProjects) {
      await writeOutboxEvent({
        eventName: Events.projectUpdateDue.name,
        payload: { projectId: id, dueOn: today },
        db: tx,
      });
    }
  });

  return { queued: dueProjects.length };
};
