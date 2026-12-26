import { InngestTestEngine } from '@inngest/test';
import { acceptProjectStewardships, removeProjectStewards } from '@op/common';
import { db } from '@op/db/client';
import { activities } from '@op/db/schema';
import { Events } from '@op/events';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import {
  listEventNotifications,
  listStewardEvents,
  seedStewardAsk,
} from '../../../testing/projectSteward';
import {
  handleProjectStewardAccepted,
  handleProjectStewardDeclined,
} from './handleProjectStewardAnswered';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

const getOnlyEvent = <T>(events: T[]): T => {
  const [event] = events;
  if (!event || events.length !== 1) {
    throw new Error(`Expected one event, got ${events.length}`);
  }
  return event;
};

const seedAnswer = async ({
  answer,
  task,
  onTestFinished,
}: {
  answer: 'accept' | 'decline';
  task: { id: string };
  onTestFinished: OnTestFinished;
}) => {
  const seeded = await seedStewardAsk(task, onTestFinished);
  const { project, asked } = seeded;
  const input = {
    user: asked.admin,
    projectId: project.id,
    stewardProfileIds: [asked.profileId],
  };

  if (answer === 'accept') {
    await acceptProjectStewardships(input);
  } else {
    await removeProjectStewards(input);
  }

  return seeded;
};

describe.concurrent('handleProjectStewardAccepted', () => {
  it('notifies the Admins of the other accepted stewards, and not the person who accepted or any Member', async ({
    task,
    onTestFinished,
  }) => {
    const { project, steward, coSteward, asked } = await seedAnswer({
      answer: 'accept',
      task,
      onTestFinished,
    });
    const event = getOnlyEvent(
      await listStewardEvents({
        event: Events.projectStewardAccepted,
        projectProfileId: project.profileId,
        onTestFinished,
      }),
    );

    const { result } = await new InngestTestEngine({
      function: handleProjectStewardAccepted,
    }).execute({ events: [event] });

    expect(result).toEqual({
      message: '2 steward accept notification(s) recorded',
    });
    const recipients = await listEventNotifications(event.id);
    expect(recipients).toEqual(
      expect.arrayContaining([
        {
          authUserId: steward.admin.id,
          category: 'relationshipRequests',
          actionRequired: false,
        },
        {
          authUserId: coSteward.admin.id,
          category: 'relationshipRequests',
          actionRequired: false,
        },
      ]),
    );
    expect(recipients).toHaveLength(2);
    expect(recipients.map(({ authUserId }) => authUserId)).not.toContain(
      asked.admin.id,
    );
  });

  it('records what the bell renders, with the person who accepted as the actor', async ({
    task,
    onTestFinished,
  }) => {
    const { project, asked } = await seedAnswer({
      answer: 'accept',
      task,
      onTestFinished,
    });
    const event = getOnlyEvent(
      await listStewardEvents({
        event: Events.projectStewardAccepted,
        projectProfileId: project.profileId,
        onTestFinished,
      }),
    );

    await new InngestTestEngine({
      function: handleProjectStewardAccepted,
    }).execute({ events: [event] });

    const [activity] = await db
      .select()
      .from(activities)
      .where(eq(activities.idempotencyKey, event.id));
    expect(activity).toMatchObject({
      verb: Events.projectStewardAccepted.name,
      actorId: expect.any(String),
      objectType: 'profile',
      objectId: asked.profileId,
      targetType: 'profile',
      targetId: project.profileId,
      snapshot: {
        organizationName: expect.any(String),
        projectName: project.name,
        projectSlug: project.slug,
      },
    });
  });

  it('records nothing when the organization left before the event runs', async ({
    task,
    onTestFinished,
  }) => {
    const { project, asked } = await seedAnswer({
      answer: 'accept',
      task,
      onTestFinished,
    });
    const event = getOnlyEvent(
      await listStewardEvents({
        event: Events.projectStewardAccepted,
        projectProfileId: project.profileId,
        onTestFinished,
      }),
    );
    await removeProjectStewards({
      user: asked.admin,
      projectId: project.id,
      stewardProfileIds: [asked.profileId],
    });

    const { result } = await new InngestTestEngine({
      function: handleProjectStewardAccepted,
    }).execute({ events: [event] });

    expect(result).toEqual({
      message: 'Steward link is no longer accepted; nothing recorded',
    });
    expect(await listEventNotifications(event.id)).toEqual([]);
  });
});

describe.concurrent('handleProjectStewardDeclined', () => {
  it('notifies the Admins of the accepted stewards, and not the person who declined', async ({
    task,
    onTestFinished,
  }) => {
    const { project, steward, coSteward, asked } = await seedAnswer({
      answer: 'decline',
      task,
      onTestFinished,
    });
    const event = getOnlyEvent(
      await listStewardEvents({
        event: Events.projectStewardDeclined,
        projectProfileId: project.profileId,
        onTestFinished,
      }),
    );

    const { result } = await new InngestTestEngine({
      function: handleProjectStewardDeclined,
    }).execute({ events: [event] });

    expect(result).toEqual({
      message: '2 steward decline notification(s) recorded',
    });
    const recipients = await listEventNotifications(event.id);
    expect(recipients.map(({ authUserId }) => authUserId).sort()).toEqual(
      [steward.admin.id, coSteward.admin.id].sort(),
    );
    expect(recipients.map(({ category }) => category)).toEqual([
      'relationshipRequests',
      'relationshipRequests',
    ]);
    expect(recipients.map(({ authUserId }) => authUserId)).not.toContain(
      asked.admin.id,
    );
  });

  it('writes the activity and the notifications once when the event runs twice', async ({
    task,
    onTestFinished,
  }) => {
    const { project } = await seedAnswer({
      answer: 'decline',
      task,
      onTestFinished,
    });
    const event = getOnlyEvent(
      await listStewardEvents({
        event: Events.projectStewardDeclined,
        projectProfileId: project.profileId,
        onTestFinished,
      }),
    );
    const run = () =>
      new InngestTestEngine({
        function: handleProjectStewardDeclined,
      }).execute({ events: [event] });

    await run();
    const { result } = await run();

    expect(result).toEqual({
      message: '0 steward decline notification(s) recorded',
    });
    expect(await listEventNotifications(event.id)).toHaveLength(2);
  });

  it('sends no decline when the asking side withdraws the ask', async ({
    task,
    onTestFinished,
  }) => {
    const { project, coSteward, asked } = await seedStewardAsk(
      task,
      onTestFinished,
    );

    await removeProjectStewards({
      user: coSteward.admin,
      projectId: project.id,
      stewardProfileIds: [asked.profileId],
    });

    expect(
      await listStewardEvents({
        event: Events.projectStewardDeclined,
        projectProfileId: project.profileId,
        onTestFinished,
      }),
    ).toEqual([]);
  });

  it('sends nothing when an accepted steward leaves or a project Admin removes one', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, project, steward, coSteward } = await seedStewardAsk(
      task,
      onTestFinished,
    );
    const otherSteward = await testData.addSteward({ project });

    await removeProjectStewards({
      user: coSteward.admin,
      projectId: project.id,
      stewardProfileIds: [coSteward.profileId],
    });
    await removeProjectStewards({
      user: steward.admin,
      projectId: project.id,
      stewardProfileIds: [otherSteward.profileId],
    });

    for (const event of [
      Events.projectStewardDeclined,
      Events.projectStewardAccepted,
    ]) {
      expect(
        await listStewardEvents({
          event,
          projectProfileId: project.profileId,
          onTestFinished,
        }),
      ).toEqual([]);
    }
  });
});
