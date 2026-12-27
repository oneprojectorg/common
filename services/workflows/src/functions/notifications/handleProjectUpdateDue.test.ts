import { InngestTestEngine } from '@inngest/test';
import { createPost, getProjectUpdateDueIdempotencyKey } from '@op/common';
import { TestProjectsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { activities, notifications, projects } from '@op/db/schema';
import { Events } from '@op/events';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { handleProjectUpdateDue } from './handleProjectUpdateDue';

const today = () => new Date().toISOString().slice(0, 10);

const runDue = (data: { projectId: string; dueOn: string }) =>
  new InngestTestEngine({ function: handleProjectUpdateDue }).execute({
    events: [{ id: randomUUID(), name: Events.projectUpdateDue.name, data }],
  });

/** A project of an organization with an Admin and a Member, due today. */
const seedDueProject = async (
  task: { id: string },
  onTestFinished: (fn: () => void | Promise<void>) => void,
) => {
  const testData = new TestProjectsDataManager(task.id, onTestFinished);
  const { project, steward } = await testData.createProject({
    data: { updateCadence: { kind: 'interval', months: 3 } },
  });
  const dueOn = today();
  await db
    .update(projects)
    .set({ nextUpdateDueOn: dueOn })
    .where(eq(projects.id, project.id));
  const idempotencyKey = getProjectUpdateDueIdempotencyKey({
    projectId: project.id,
    dueOn,
  });
  onTestFinished(async () => {
    await db
      .delete(activities)
      .where(eq(activities.idempotencyKey, idempotencyKey));
  });

  return { project, steward, dueOn, idempotencyKey };
};

const remindedAuthUserIds = async (idempotencyKey: string) => {
  const rows = await db
    .select({ authUserId: notifications.authUserId })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(eq(activities.idempotencyKey, idempotencyKey));

  return rows.map(({ authUserId }) => authUserId).sort();
};

describe.concurrent('handleProjectUpdateDue', () => {
  it('records one system activity and reminds each member of the steward organizations once, however often it runs', async ({
    task,
    onTestFinished,
  }) => {
    const { project, steward, dueOn, idempotencyKey } = await seedDueProject(
      task,
      onTestFinished,
    );

    const first = await runDue({ projectId: project.id, dueOn });
    const second = await runDue({ projectId: project.id, dueOn });

    expect(first.result).toEqual({
      message: '2 project update reminder(s) recorded',
    });
    expect(second.result).toEqual({
      message: '0 project update reminder(s) recorded',
    });

    const rows = await db
      .select()
      .from(activities)
      .where(eq(activities.idempotencyKey, idempotencyKey));
    expect(rows).toEqual([
      expect.objectContaining({
        verb: 'update_due',
        actorId: null,
        objectType: 'project',
        objectId: project.id,
        snapshot: {
          projectName: project.name,
          projectSlug: project.slug,
          dueOn,
          lastUpdatedAt: null,
        },
      }),
    ]);
    expect(await remindedAuthUserIds(idempotencyKey)).toEqual(
      [steward.admin.id, steward.member.id].sort(),
    );
  });

  it('reminds nobody when an update moved the due date before the run', async ({
    task,
    onTestFinished,
  }) => {
    const { project, steward, dueOn, idempotencyKey } = await seedDueProject(
      task,
      onTestFinished,
    );
    await createPost({
      content: 'Done for this quarter.',
      attachmentIds: [],
      profileId: project.profileId,
      authUserId: steward.admin.id,
    });

    const { result } = await runDue({ projectId: project.id, dueOn });

    expect(result).toEqual({
      message: 'Update is no longer due on this day; nothing recorded',
    });
    expect(await remindedAuthUserIds(idempotencyKey)).toEqual([]);
  });
});
