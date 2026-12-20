import { InngestTestEngine } from '@inngest/test';
import { restoreProject, setProjectStatus } from '@op/common';
import { db } from '@op/db/client';
import { activities, eventOutbox } from '@op/db/schema';
import { Events } from '@op/events';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import {
  getPersonProfileId,
  seedFollowedProject,
} from '../../../testing/projectUpdate';
import { notificationsFor } from '../../../testing/proposalComment';
import { handleProjectArchived } from './handleProjectArchived';
import { handleProjectUpdatePosted } from './handleProjectUpdatePosted';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

/** A followed project whose steward Admin archives it with a reason update. */
const seedArchivedProject = async (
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

const runArchived = (
  event: Awaited<
    ReturnType<Awaited<ReturnType<typeof seedArchivedProject>>['archive']>
  >,
) =>
  new InngestTestEngine({ function: handleProjectArchived }).execute({
    events: [event],
  });

const runUpdate = (
  event: Awaited<ReturnType<typeof seedArchivedProject>>['updateEvent'],
) =>
  new InngestTestEngine({
    function: handleProjectUpdatePosted,
    steps: [{ id: 'request-email', handler: () => ({ ids: [] }) }],
  }).execute({ events: [event] });

describe.concurrent('handleProjectArchived', () => {
  it('notifies each person and each organization Admin that follows the project, never the person who archived', async ({
    task,
    onTestFinished,
  }) => {
    const { follower, followingOrganization, steward, follow, archive } =
      await seedArchivedProject(task, onTestFinished);
    await follow(await getPersonProfileId(steward.admin));
    const event = await archive();

    const { result } = await runArchived(event);

    expect(result).toEqual({
      message: '2 project archive notification(s) recorded',
    });
    expect(await notificationsFor(follower.id, event.id)).toHaveLength(1);
    expect(
      await notificationsFor(followingOrganization.admin.id, event.id),
    ).toHaveLength(1);
    expect(
      await notificationsFor(followingOrganization.member.id, event.id),
    ).toEqual([]);
    expect(await notificationsFor(steward.admin.id, event.id)).toEqual([]);
  });

  it('records the project and the reason for the bell', async ({
    task,
    onTestFinished,
  }) => {
    const { project, postId, archive } = await seedArchivedProject(
      task,
      onTestFinished,
    );
    const event = await archive();

    await runArchived(event);

    const [activity] = await db
      .select()
      .from(activities)
      .where(eq(activities.idempotencyKey, event.id));
    expect(activity).toMatchObject({
      verb: Events.projectArchived.name,
      objectType: 'post',
      objectId: postId,
      targetType: 'profile',
      targetId: project.profileId,
      snapshot: {
        projectName: project.name,
        projectSlug: project.slug,
        noteExcerpt: 'The site closed for good. We could not renew the lease.',
      },
    });
  });

  it('sends the follower one notification: the reason update records nothing of its own', async ({
    task,
    onTestFinished,
  }) => {
    const { follower, updateEvent, archive } = await seedArchivedProject(
      task,
      onTestFinished,
    );
    const event = await archive();

    const { result } = await runUpdate(updateEvent);
    await runArchived(event);

    expect(result).toEqual({
      message:
        'Moderation hides the update, or it is the reason of an archive; no notification',
    });
    expect(await notificationsFor(follower.id, updateEvent.id)).toEqual([]);
    expect(await notificationsFor(follower.id, event.id)).toHaveLength(1);
  });

  it('records nothing when the followers already heard the reason as an update', async ({
    task,
    onTestFinished,
  }) => {
    const { follower, updateEvent, archive } = await seedArchivedProject(
      task,
      onTestFinished,
    );
    await runUpdate(updateEvent);
    const event = await archive();

    await runArchived(event);

    expect(await notificationsFor(follower.id, updateEvent.id)).toHaveLength(
      1,
    );
    expect(await notificationsFor(follower.id, event.id)).toEqual([]);
  });

  it('notifies nobody when the project was restored before the fan-out', async ({
    task,
    onTestFinished,
  }) => {
    const { follower, project, steward, archive } = await seedArchivedProject(
      task,
      onTestFinished,
    );
    const event = await archive();
    await restoreProject({ user: steward.admin, projectId: project.id });

    const { result } = await runArchived(event);

    expect(result).toEqual({
      message: 'Project is no longer archived; nothing recorded',
    });
    expect(await notificationsFor(follower.id, event.id)).toEqual([]);
  });
});
