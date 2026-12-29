import { TestProjectsDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { posts } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { getNextCadenceDate } from '../cadence';
import { createPost } from '../posts/createPost';
import { getProjectPhases } from './getProjectPhases';
import { setProjectStatus } from './setProjectStatus';
import { setProjectUpdateCadence } from './setProjectUpdateCadence';

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

const getUtcDayFromToday = (days: number) =>
  new Date(Date.now() + days * MILLISECONDS_PER_DAY).toISOString().slice(0, 10);

const getNextUpdateDueOn = async (projectId: string) => {
  const project = await db.query.projects.findFirst({
    where: { id: projectId },
    columns: { nextUpdateDueOn: true },
  });

  return project?.nextUpdateDueOn;
};

/** A project of a new steward organization with a list cadence. */
const seedProject = async ({
  testData,
  dates,
}: {
  testData: TestProjectsDataManager;
  dates: string[];
}) => {
  const seeded = await testData.createProject({
    data: { updateCadence: { kind: 'dates', dates } },
  });

  const postUpdate = async (content = 'Work goes on.') => {
    const post = await createPost({
      content,
      attachmentIds: [],
      profileId: seeded.project.profileId,
      authUserId: seeded.steward.admin.id,
    });
    return post.id;
  };

  return { ...seeded, postUpdate };
};

describe.concurrent('project update due', () => {
  it('asks for the first set date after an update, and owes nothing after the last date', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, postUpdate } = await seedProject({
      testData,
      dates: [getUtcDayFromToday(-3), getUtcDayFromToday(10)],
    });
    expect(project.nextUpdateDueOn).toBe(getUtcDayFromToday(10));

    await postUpdate();
    expect(await getNextUpdateDueOn(project.id)).toBe(getUtcDayFromToday(10));

    const otherProject = await seedProject({
      testData,
      dates: [getUtcDayFromToday(-3), getUtcDayFromToday(0)],
    });
    expect(otherProject.project.nextUpdateDueOn).toBeNull();
  });

  it('does not move the due date for a reply', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject({
      data: { updateCadence: { kind: 'interval', months: 1 } },
    });
    const update = await createPost({
      content: 'Planted.',
      attachmentIds: [],
      profileId: project.profileId,
      authUserId: steward.admin.id,
    });
    await db
      .update(posts)
      .set({ createdAt: new Date(0).toISOString() })
      .where(eq(posts.id, update.id));
    const dueBefore = await getNextUpdateDueOn(project.id);

    await createPost({
      content: 'Thanks!',
      attachmentIds: [],
      parentPostId: update.id,
      authUserId: steward.admin.id,
    });

    expect(await getNextUpdateDueOn(project.id)).toBe(dueBefore);
  });

  it('clears the due date in the last phase and when dropped, keeps it on hold, and asks again from the last update when it moves back', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward, postUpdate } = await seedProject({
      testData,
      dates: [getUtcDayFromToday(3), getUtcDayFromToday(9)],
    });
    const phases = await getProjectPhases({ processInstanceId: null });
    const firstPhase = phases.at(0);
    const lastPhase = phases.at(-1);

    if (!firstPhase || !lastPhase) {
      throw new Error('The default phase list is empty');
    }

    await setProjectStatus({
      user: steward.admin,
      projectId: project.id,
      status: 'on_hold',
      postId: await postUpdate('Paused for winter.'),
    });
    expect(await getNextUpdateDueOn(project.id)).toBe(getUtcDayFromToday(3));

    await setProjectStatus({
      user: steward.admin,
      projectId: project.id,
      status: lastPhase.id,
    });
    expect(await getNextUpdateDueOn(project.id)).toBeNull();

    await postUpdate();
    expect(await getNextUpdateDueOn(project.id)).toBeNull();

    await setProjectStatus({
      user: steward.admin,
      projectId: project.id,
      status: firstPhase.id,
    });
    expect(await getNextUpdateDueOn(project.id)).toBe(getUtcDayFromToday(3));

    await setProjectStatus({
      user: steward.admin,
      projectId: project.id,
      status: 'dropped',
      postId: await postUpdate('We stopped.'),
    });
    expect(await getNextUpdateDueOn(project.id)).toBeNull();
  });

  it('asks from today, not for a past date, when the cadence changes and when the project moves back from the last phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject({
      data: { updateCadence: { kind: 'interval', months: 6 } },
    });
    const update = await createPost({
      content: 'Planted.',
      attachmentIds: [],
      profileId: project.profileId,
      authUserId: steward.admin.id,
    });
    await db
      .update(posts)
      .set({
        createdAt: new Date(
          Date.now() - 120 * MILLISECONDS_PER_DAY,
        ).toISOString(),
      })
      .where(eq(posts.id, update.id));
    const phases = await getProjectPhases({ processInstanceId: null });
    const firstPhase = phases.at(0);
    const lastPhase = phases.at(-1);

    if (!firstPhase || !lastPhase) {
      throw new Error('The default phase list is empty');
    }

    const oneMonthAfterToday = getNextCadenceDate({
      cadence: { kind: 'interval', months: 1 },
      after: getUtcDayFromToday(0),
    });

    await setProjectUpdateCadence({
      user: steward.admin,
      projectId: project.id,
      updateCadence: { kind: 'interval', months: 1 },
    });
    expect(await getNextUpdateDueOn(project.id)).toBe(oneMonthAfterToday);

    await setProjectUpdateCadence({
      user: steward.admin,
      projectId: project.id,
      updateCadence: {
        kind: 'dates',
        dates: [getUtcDayFromToday(-30), getUtcDayFromToday(20)],
      },
    });
    expect(await getNextUpdateDueOn(project.id)).toBe(getUtcDayFromToday(20));

    await setProjectUpdateCadence({
      user: steward.admin,
      projectId: project.id,
      updateCadence: { kind: 'interval', months: 1 },
    });
    await setProjectStatus({
      user: steward.admin,
      projectId: project.id,
      status: lastPhase.id,
    });
    await setProjectStatus({
      user: steward.admin,
      projectId: project.id,
      status: firstPhase.id,
    });
    expect(await getNextUpdateDueOn(project.id)).toBe(oneMonthAfterToday);
  });
});
