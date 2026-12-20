import { InngestTestEngine } from '@inngest/test';
import {
  acceptProjectStewardships,
  addProjectStewards,
  removeProjectStewards,
} from '@op/common';
import { TestProjectsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { activities, eventOutbox, notifications } from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { notificationsFor } from '../../../testing/proposalComment';
import { handleProjectStewardAsked } from './handleProjectStewardAsked';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

const run = (event: Awaited<ReturnType<typeof listAskedEvents>>[number]) =>
  new InngestTestEngine({
    function: handleProjectStewardAsked,
    steps: [{ id: 'request-email', handler: () => ({ ids: [] }) }],
  }).execute({ events: [event] });

/** A project whose steward Admin asks one other organization to co-steward. */
const seedAskedProject = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const testData = new TestProjectsDataManager(task.id, onTestFinished);
  const [{ project, steward }, asked] = await Promise.all([
    testData.createProject(),
    testData.createStewardOrganization(),
  ]);

  await addProjectStewards({
    user: steward.admin,
    projectId: project.id,
    stewardProfileIds: [asked.profileId],
  });
  const [event] = await listAskedEvents({
    projectProfileId: project.profileId,
    onTestFinished,
  });

  if (!event) {
    throw new Error('Seed failed: no outbox row for the steward ask');
  }

  return { testData, project, steward, asked, event };
};

describe.concurrent('handleProjectStewardAsked', () => {
  it('notifies each Admin of the asked organization once, and not its Members or the asker', async ({
    task,
    onTestFinished,
  }) => {
    const { steward, asked, event } = await seedAskedProject(
      task,
      onTestFinished,
    );

    const { result } = await run(event);

    expect(result).toEqual({
      message: '1 steward ask notification(s) recorded; email requested',
    });
    expect(await notificationsFor(asked.admin.id, event.id)).toHaveLength(1);
    expect(await notificationsFor(asked.member.id, event.id)).toEqual([]);
    expect(await notificationsFor(steward.admin.id, event.id)).toEqual([]);
  });

  it('requests the email for the ask once its notifications exist', async ({
    task,
    onTestFinished,
  }) => {
    const { steward, asked, project, event } = await seedAskedProject(
      task,
      onTestFinished,
    );

    const { ctx } = await run(event);

    expect(ctx.step.sendEvent).toHaveBeenCalledWith('request-email', {
      name: Events.projectStewardAskNotified.name,
      data: expect.objectContaining({
        projectProfileId: project.profileId,
        stewardProfileId: asked.profileId,
        actorAuthUserId: steward.admin.id,
        askEventId: event.id,
      }),
    });
  });

  it('requests no email for an ask answered before the event runs', async ({
    task,
    onTestFinished,
  }) => {
    const { project, asked, event } = await seedAskedProject(
      task,
      onTestFinished,
    );
    await acceptProjectStewardships({
      user: asked.admin,
      projectId: project.id,
      stewardProfileIds: [asked.profileId],
    });

    const { ctx } = await run(event);

    expect(ctx.step.sendEvent).not.toHaveBeenCalled();
  });

  it('records what the bell renders and links to the project', async ({
    task,
    onTestFinished,
  }) => {
    const { project, asked, event } = await seedAskedProject(
      task,
      onTestFinished,
    );

    await run(event);

    const [activity] = await db
      .select()
      .from(activities)
      .where(eq(activities.idempotencyKey, event.id));
    expect(activity).toMatchObject({
      verb: Events.projectStewardAsked.name,
      objectType: 'profile',
      objectId: asked.profileId,
      targetType: 'profile',
      targetId: project.profileId,
      snapshot: {
        askerName: expect.any(String),
        organizationName: expect.any(String),
        projectName: project.name,
        projectSlug: project.slug,
      },
    });
  });

  it('writes the activity and the notifications once when the event runs twice', async ({
    task,
    onTestFinished,
  }) => {
    const { asked, event } = await seedAskedProject(task, onTestFinished);

    await run(event);
    const { result } = await run(event);

    expect(result).toEqual({
      message: '0 steward ask notification(s) recorded; email requested',
    });
    expect(await notificationsFor(asked.admin.id, event.id)).toHaveLength(1);
    expect(
      await db
        .select({ id: activities.id })
        .from(activities)
        .where(eq(activities.idempotencyKey, event.id)),
    ).toHaveLength(1);
  });

  it('records nothing for an ask answered before the event runs', async ({
    task,
    onTestFinished,
  }) => {
    const { project, asked, event } = await seedAskedProject(
      task,
      onTestFinished,
    );
    await acceptProjectStewardships({
      user: asked.admin,
      projectId: project.id,
      stewardProfileIds: [asked.profileId],
    });

    const { result } = await run(event);

    expect(result).toEqual({
      message: 'Steward ask is answered or gone; nothing recorded',
    });
    expect(await notificationsFor(asked.admin.id, event.id)).toEqual([]);
  });

  it('writes no outbox row for an organization that joins at once', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, own] = await Promise.all([
      testData.createProject(),
      testData.createStewardOrganization(),
    ]);
    await testData.addOrganizationMember({
      user: steward.admin,
      organizationId: own.organizationId,
      role: 'Admin',
    });

    await addProjectStewards({
      user: steward.admin,
      projectId: project.id,
      stewardProfileIds: [own.profileId],
    });

    expect(
      await listAskedEvents({
        projectProfileId: project.profileId,
        onTestFinished,
      }),
    ).toEqual([]);
  });
});

describe.concurrent('resolving the steward ask notification', () => {
  it('resolves the ask for its recipients when the organization accepts', async ({
    task,
    onTestFinished,
  }) => {
    const { project, asked, event } = await seedAskedProject(
      task,
      onTestFinished,
    );
    await run(event);

    await acceptProjectStewardships({
      user: asked.admin,
      projectId: project.id,
      stewardProfileIds: [asked.profileId],
    });

    expect(await resolvedAtFor(asked.admin.id, event.id)).toEqual([
      expect.any(String),
    ]);
  });

  it('resolves the ask when the organization declines', async ({
    task,
    onTestFinished,
  }) => {
    const { project, asked, event } = await seedAskedProject(
      task,
      onTestFinished,
    );
    await run(event);

    await removeProjectStewards({
      user: asked.admin,
      projectId: project.id,
      stewardProfileIds: [asked.profileId],
    });

    expect(await resolvedAtFor(asked.admin.id, event.id)).toEqual([
      expect.any(String),
    ]);
  });

  it('resolves the ask when the asking side withdraws it', async ({
    task,
    onTestFinished,
  }) => {
    const { project, steward, asked, event } = await seedAskedProject(
      task,
      onTestFinished,
    );
    await run(event);

    await removeProjectStewards({
      user: steward.admin,
      projectId: project.id,
      stewardProfileIds: [asked.profileId],
    });

    expect(await resolvedAtFor(asked.admin.id, event.id)).toEqual([
      expect.any(String),
    ]);
  });

  it('leaves the ask to another organization open', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, project, steward, asked, event } = await seedAskedProject(
      task,
      onTestFinished,
    );
    const other = await testData.createStewardOrganization();
    await addProjectStewards({
      user: steward.admin,
      projectId: project.id,
      stewardProfileIds: [other.profileId],
    });
    const otherEvent = (
      await listAskedEvents({
        projectProfileId: project.profileId,
        onTestFinished,
      })
    ).find(({ data }) => data.stewardProfileId === other.profileId);
    if (!otherEvent) {
      throw new Error('Seed failed: no outbox row for the second ask');
    }
    await run(event);
    await run(otherEvent);

    await acceptProjectStewardships({
      user: asked.admin,
      projectId: project.id,
      stewardProfileIds: [asked.profileId],
    });

    expect(await resolvedAtFor(other.admin.id, otherEvent.id)).toEqual([null]);
  });
});

/** The `resolved_at` of each notification of one outbox event for a user. */
const resolvedAtFor = async (authUserId: string, idempotencyKey: string) => {
  const rows = await db
    .select({ resolvedAt: notifications.resolvedAt })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(
      and(
        eq(notifications.authUserId, authUserId),
        eq(activities.idempotencyKey, idempotencyKey),
      ),
    );

  return rows.map(({ resolvedAt }) => resolvedAt);
};

/** The steward-ask outbox rows of a project, deleted with their activities after the test. */
const listAskedEvents = async ({
  projectProfileId,
  onTestFinished,
}: {
  projectProfileId: string;
  onTestFinished: OnTestFinished;
}) => {
  const rows = await db
    .select()
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.projectStewardAsked.name),
        sql`${eventOutbox.payload}->>'projectProfileId' = ${projectProfileId}`,
      ),
    );

  onTestFinished(async () => {
    for (const row of rows) {
      await db.delete(activities).where(eq(activities.idempotencyKey, row.id));
      await db.delete(eventOutbox).where(eq(eventOutbox.id, row.id));
    }
  });

  return rows.map((row) => ({
    id: row.id,
    name: Events.projectStewardAsked.name,
    data: Events.projectStewardAsked.schema.parse(row.payload),
  }));
};
