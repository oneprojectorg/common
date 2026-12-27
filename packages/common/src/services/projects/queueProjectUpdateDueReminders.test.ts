import { TestProjectsDataManager } from '@op/common/testing';
import { db, eq, sql } from '@op/db/client';
import { eventOutbox, projects } from '@op/db/schema';
import { Events } from '@op/events';
import { describe, expect, it } from 'vitest';

import { createPost } from '../posts/createPost';
import { queueProjectUpdateDueReminders } from './queueProjectUpdateDueReminders';
import { setProjectStatus } from './setProjectStatus';
import { getUtcDay } from './utils';

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

describe('queueProjectUpdateDueReminders', () => {
  it('queues one reminder for each project due today that still owes updates', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const today = getUtcDay(new Date());
    const tomorrow = getUtcDay(new Date(Date.now() + MILLISECONDS_PER_DAY));
    const yesterday = getUtcDay(new Date(Date.now() - MILLISECONDS_PER_DAY));
    const steward = await testData.createStewardOrganization();
    const createProject = async (nextUpdateDueOn: string) => {
      const { project } = await testData.createProject({
        steward,
        data: { updateCadence: { kind: 'interval', months: 1 } },
      });
      await db
        .update(projects)
        .set({ nextUpdateDueOn })
        .where(eq(projects.id, project.id));
      return project;
    };

    const [dueToday, dueTomorrow, missedYesterday, archived] =
      await Promise.all([
        createProject(today),
        createProject(tomorrow),
        createProject(yesterday),
        createProject(today),
      ]);
    const reason = await createPost({
      content: 'Closed.',
      attachmentIds: [],
      profileId: archived.profileId,
      authUserId: steward.admin.id,
    });
    await setProjectStatus({
      user: steward.admin,
      projectId: archived.id,
      status: 'archived',
      postId: reason.id,
    });
    // An archive clears the date; a stale one must still not be reminded.
    await db
      .update(projects)
      .set({ nextUpdateDueOn: today })
      .where(eq(projects.id, archived.id));

    const ourProjectIds = [
      dueToday.id,
      dueTomorrow.id,
      missedYesterday.id,
      archived.id,
    ];
    const queuedFor = sql`${eventOutbox.eventName} = ${Events.projectUpdateDue.name} and ${eventOutbox.payload}->>'projectId' in (${sql.join(
      ourProjectIds.map((id) => sql`${id}`),
      sql`, `,
    )})`;
    onTestFinished(async () => {
      await db.delete(eventOutbox).where(queuedFor);
    });

    await queueProjectUpdateDueReminders({ today });

    const rows = await db
      .select({ payload: eventOutbox.payload })
      .from(eventOutbox)
      .where(queuedFor);
    expect(
      rows.map(({ payload }) => Events.projectUpdateDue.schema.parse(payload)),
    ).toEqual([{ projectId: dueToday.id, dueOn: today }]);
  });
});
