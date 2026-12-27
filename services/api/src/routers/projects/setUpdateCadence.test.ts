import { TestProjectsDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { projects } from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createProcessWithSelection } from '../../test/helpers/processSelectionTestUtils';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

const getUtcDayFromToday = (days: number) =>
  new Date(Date.now() + days * MILLISECONDS_PER_DAY).toISOString().slice(0, 10);

/** `months` months after `from`, on the last day of a shorter month. */
const getUtcDayMonthsFromToday = (months: number, from = new Date()) => {
  const today = from;
  const lastDay = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + months + 1, 0),
  ).getUTCDate();

  return new Date(
    Date.UTC(
      today.getUTCFullYear(),
      today.getUTCMonth() + months,
      Math.min(today.getUTCDate(), lastDay),
    ),
  )
    .toISOString()
    .slice(0, 10);
};

const anyCadence = { kind: 'interval', months: 3 } as const;

describeAccessTierGating('projects.setUpdateCadence', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(
        caller.projects.setUpdateCadence({
          projectId: randomUUID(),
          updateCadence: anyCadence,
        }),
        'none',
      );
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.projects.setUpdateCadence({
          projectId: randomUUID(),
          updateCadence: anyCadence,
        }),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.projects.setUpdateCadence({
          projectId: randomUUID(),
          updateCadence: anyCadence,
        }),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.projects.setUpdateCadence({
          projectId: randomUUID(),
          updateCadence: anyCadence,
        }),
      );
    },
  ),
});

describe.concurrent('projects.setUpdateCadence', () => {
  it('asks for an update one interval after the project was created, which get returns too', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');

    const saved = await caller.projects.setUpdateCadence({
      projectId: project.id,
      updateCadence: { kind: 'interval', months: 3 },
    });

    const expected = {
      updateCadence: { kind: 'interval', months: 3 },
      nextUpdateDueOn: getUtcDayMonthsFromToday(3),
      isUpdateOverdue: false,
    };
    expect(saved).toMatchObject(expected);

    const read = await caller.projects.get({ slug: project.slug });
    expect(read).toMatchObject({
      ...expected,
      access: { setUpdateCadence: true },
    });
  });

  it('asks for the first set date after the project was created, and clears both columns for no set cadence', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');
    const today = getUtcDayFromToday(0);
    const later = getUtcDayFromToday(40);

    const withDates = await caller.projects.setUpdateCadence({
      projectId: project.id,
      updateCadence: {
        kind: 'dates',
        dates: [later, today, getUtcDayFromToday(-5), later],
      },
    });

    expect(withDates).toMatchObject({
      updateCadence: {
        kind: 'dates',
        dates: [getUtcDayFromToday(-5), today, later],
      },
      nextUpdateDueOn: later,
      isUpdateOverdue: false,
    });

    const cleared = await caller.projects.setUpdateCadence({
      projectId: project.id,
      updateCadence: null,
    });

    expect(cleared).toMatchObject({
      updateCadence: null,
      nextUpdateDueOn: null,
      isUpdateOverdue: false,
    });
  });

  it('counts from the last update, so a long silence is overdue at once', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');
    const createdAt = new Date(Date.now() - 100 * MILLISECONDS_PER_DAY);
    await db
      .update(projects)
      .set({ createdAt: createdAt.toISOString() })
      .where(eq(projects.id, project.id));

    const saved = await caller.projects.setUpdateCadence({
      projectId: project.id,
      updateCadence: { kind: 'interval', months: 1 },
    });

    expect(saved).toMatchObject({
      nextUpdateDueOn: getUtcDayMonthsFromToday(1, createdAt),
      isUpdateOverdue: true,
    });

    await caller.posts.createPost({
      content: 'Back at it.',
      profileId: project.profileId,
    });

    const afterPost = await caller.projects.get({ slug: project.slug });
    expect(afterPost).toMatchObject({
      nextUpdateDueOn: getUtcDayMonthsFromToday(1),
      isUpdateOverdue: false,
    });
  });

  it('keeps the cadence of an archived project without a due date, and asks again on restore', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');
    const reason = await caller.posts.createPost({
      content: 'The site closed.',
      profileId: project.profileId,
    });
    await caller.projects.setStatus({
      projectId: project.id,
      status: 'archived',
      postId: reason.id,
    });

    const saved = await caller.projects.setUpdateCadence({
      projectId: project.id,
      updateCadence: { kind: 'interval', months: 1 },
    });

    expect(saved).toMatchObject({
      updateCadence: { kind: 'interval', months: 1 },
      nextUpdateDueOn: null,
    });

    await caller.projects.restore({ projectId: project.id });

    const restored = await caller.projects.get({ slug: project.slug });
    expect(restored.nextUpdateDueOn).toBe(getUtcDayMonthsFromToday(1));
  });

  it('lets only an admin of the process set the cadence of a project made from it', async (context) => {
    const { projects, instanceId, selected, caller } =
      await createProcessWithSelection(context);
    const { items } = await caller.projects.createFromProposals({
      processInstanceId: instanceId,
      updateCadence: { kind: 'interval', months: 6 },
      projects: [{ proposalIds: selected.map(({ id }) => id) }],
    });
    const [project] = items;

    if (!project) {
      throw new Error('No project made');
    }

    projects.trackProject(project);
    const coSteward = await projects.addSteward({ project });
    const coStewardCaller = await createAuthenticatedCaller(
      coSteward.admin.email ?? '',
    );

    expect(project.nextUpdateDueOn).toBe(getUtcDayMonthsFromToday(6));

    const coStewardRead = await coStewardCaller.projects.get({
      slug: project.slug,
    });
    expect(coStewardRead.access).toMatchObject({
      update: true,
      setUpdateCadence: false,
    });
    expect(coStewardRead.process?.organizationName).toEqual(expect.any(String));
    await expect(
      coStewardCaller.projects.setUpdateCadence({
        projectId: project.id,
        updateCadence: null,
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });

    const saved = await caller.projects.setUpdateCadence({
      projectId: project.id,
      updateCadence: { kind: 'interval', months: 1 },
    });
    expect(saved.nextUpdateDueOn).toBe(getUtcDayMonthsFromToday(1));
  });
});
