import { setProjectStatus } from '@op/common';
import { db } from '@op/db/client';
import { activities, eventOutbox } from '@op/db/schema';
import { Events } from '@op/events';
import { eq, sql } from 'drizzle-orm';

import { seedFollowedProject } from './projectUpdate';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

/** A followed project whose steward Admin archives it with a reason update. */
export const seedArchivedProject = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const seed = await seedFollowedProject(task, onTestFinished);
  const { event: updateEvent, postId } = await seed.postUpdate({
    content: 'The site closed for good. We could not renew the lease.',
  });

  const archive = async () => {
    const { project, steward } = seed;
    await setProjectStatus({
      user: steward.admin,
      projectId: project.id,
      status: 'archived',
      postId,
    });
    const [row] = await db
      .select()
      .from(eventOutbox)
      .where(
        sql`${eventOutbox.eventName} = ${Events.projectArchived.name} and ${eventOutbox.payload}->>'projectProfileId' = ${project.profileId}`,
      );
    if (!row) {
      throw new Error('Seed failed: no outbox row for the archive');
    }
    onTestFinished(async () => {
      await db.delete(activities).where(eq(activities.idempotencyKey, row.id));
      await db.delete(eventOutbox).where(eq(eventOutbox.id, row.id));
    });

    return {
      id: row.id,
      name: Events.projectArchived.name,
      data: Events.projectArchived.schema.parse(row.payload),
    };
  };

  return { ...seed, updateEvent, postId, archive };
};
