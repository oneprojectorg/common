import {
  TestDecisionsDataManager,
  TestProjectsDataManager,
} from '@op/common/testing';
import { db, eq, sql } from '@op/db/client';
import {
  processInstances,
  profileStatusUpdates,
  profiles,
  projects,
} from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { NotFoundError, UnauthorizedError, ValidationError } from '../../utils';
import { listProjects } from './listProjects';
import { setProjectStatus } from './setProjectStatus';

// Later than any project another test makes, and microseconds apart: a cursor
// that went through a JS Date would drop them and repeat or skip a row.
const NEWER = '2999-01-01 00:00:00.000002+00';
const OLDER = '2999-01-01 00:00:00.000001+00';

const setCreatedAt = (projectId: string, createdAt: string) =>
  db.update(projects).set({ createdAt }).where(eq(projects.id, projectId));

// No service links a project to a process yet, so the tests write the column.
const setProcessInstance = (projectId: string, processInstanceId: string) =>
  db
    .update(projects)
    .set({ processInstanceId })
    .where(eq(projects.id, projectId));

const setName = (profileId: string, name: string) =>
  db.update(profiles).set({ name }).where(eq(profiles.id, profileId));

const setProcessPhases = (processInstanceId: string, phases: unknown) =>
  db
    .update(processInstances)
    .set({
      instanceData: sql`coalesce(${processInstances.instanceData}, '{}'::jsonb) || jsonb_build_object('config', coalesce(${processInstances.instanceData} -> 'config', '{}'::jsonb) || jsonb_build_object('projectPhases', ${JSON.stringify(phases)}::jsonb))`,
    })
    .where(eq(processInstances.id, processInstanceId));

/** Every page of the list, as ids, one array per page. */
const listPages = async (
  input: Omit<Parameters<typeof listProjects>[0], 'cursor'>,
): Promise<string[][]> => {
  const pages: string[][] = [];
  let cursor: string | null = null;

  do {
    const page = await listProjects({ ...input, cursor });
    pages.push(page.items.map(({ id }) => id));
    cursor = page.next;
  } while (cursor);

  return pages;
};

const byId = (ids: string[]) => [...ids].sort();

// One after another: projects of one name made at once can race for a slug.
const createProjects = async ({
  testData,
  steward,
  count,
}: {
  testData: TestProjectsDataManager;
  steward: Awaited<
    ReturnType<TestProjectsDataManager['createProject']>
  >['steward'];
  count: number;
}) => {
  const created = [];
  for (let i = 0; i < count; i++) {
    created.push(await testData.createProject({ steward }));
  }
  return created;
};

describe('listProjects', () => {
  it('lists projects newest first and pages through them with a cursor', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project: older, steward } = await testData.createProject();
    const { project: tiedFirst } = await testData.createProject({ steward });
    const { project: tiedSecond } = await testData.createProject({ steward });

    await Promise.all([
      setCreatedAt(older.id, OLDER),
      setCreatedAt(tiedFirst.id, NEWER),
      setCreatedAt(tiedSecond.id, NEWER),
    ]);
    // Equal timestamps fall back to the id, descending.
    const tied = [tiedFirst.id, tiedSecond.id].sort().reverse();
    const user = steward.admin;

    const firstPage = await listProjects({ user, cursor: null, limit: 2 });
    expect(firstPage.items.map((project) => project.id)).toEqual(tied);
    expect(firstPage.next).not.toBeNull();

    const secondPage = await listProjects({
      user,
      cursor: firstPage.next,
      limit: 2,
    });
    expect(secondPage.items[0]).toMatchObject({
      id: older.id,
      name: older.name,
      slug: older.slug,
    });
  });

  it('lists only the projects one profile stewards, across pages', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project: older, steward } = await testData.createProject();
    const { project: tiedFirst } = await testData.createProject({ steward });
    const { project: tiedSecond } = await testData.createProject({ steward });
    const { project: otherProject } = await testData.createProject();

    await Promise.all([
      setCreatedAt(older.id, '2001-01-01 00:00:00.000001+00'),
      setCreatedAt(tiedFirst.id, '2001-01-01 00:00:00.000002+00'),
      setCreatedAt(tiedSecond.id, '2001-01-01 00:00:00.000002+00'),
      // Newest of all, so it would lead an unfiltered page.
      setCreatedAt(otherProject.id, NEWER),
    ]);
    const tied = [tiedFirst.id, tiedSecond.id].sort().reverse();
    const input = {
      user: steward.member,
      stewardProfileId: steward.profileId,
      limit: 2,
    };

    const firstPage = await listProjects({ ...input, cursor: null });
    expect(firstPage.items.map((project) => project.id)).toEqual(tied);

    const secondPage = await listProjects({ ...input, cursor: firstPage.next });
    expect(secondPage.items.map((project) => project.id)).toEqual([older.id]);
    expect(secondPage.next).toBeNull();
  });

  it('lists each project an organization of the caller stewards once, with its stewards in the order they were added', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [first, second] = await Promise.all([
      testData.createStewardOrganization(),
      testData.createStewardOrganization(),
    ]);
    const caller = first.admin;
    await testData.addOrganizationMember({
      user: caller,
      organizationId: second.organizationId,
      role: 'Member',
    });

    const { project: byFirst } = await testData.createProject({
      steward: first,
    });
    const { project: byBoth } = await testData.createProject({
      steward: first,
    });
    await testData.addSteward({ project: byBoth, steward: second });
    const { project: bySecond } = await testData.createProject({
      steward: second,
    });
    const { project: notTheCallers } = await testData.createProject();

    await Promise.all([
      setCreatedAt(byFirst.id, '2002-01-01 00:00:00.000001+00'),
      setCreatedAt(byBoth.id, '2002-01-01 00:00:00.000002+00'),
      setCreatedAt(bySecond.id, '2002-01-01 00:00:00.000003+00'),
      setCreatedAt(notTheCallers.id, NEWER),
    ]);
    const input = {
      user: caller,
      stewardedByCallerOrganizations: true,
      limit: 2,
    };

    const firstPage = await listProjects({ ...input, cursor: null });
    expect(firstPage.items.map((project) => project.id)).toEqual([
      bySecond.id,
      byBoth.id,
    ]);
    expect(firstPage.items[1]?.stewards.map((steward) => steward.id)).toEqual([
      first.profileId,
      second.profileId,
    ]);

    const secondPage = await listProjects({ ...input, cursor: firstPage.next });
    expect(secondPage.items.map((project) => project.id)).toEqual([byFirst.id]);
    expect(secondPage.next).toBeNull();

    const outsider = await testData.createUser();
    await expect(
      listProjects({ ...input, user: outsider, cursor: null }),
    ).resolves.toEqual({ items: [], next: null, total: 0 });
  });

  it('lists only the projects of one or several processes, combined with statuses, across pages', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const decisions = new TestDecisionsDataManager(task.id, onTestFinished);
    const { user, instances } = await decisions.createDecisionSetup({
      instanceCount: 3,
    });
    const [first, second, third] = instances.map(({ instance }) => instance.id);
    if (!first || !second || !third) {
      throw new Error('Expected three process instances');
    }

    const { project: oldestOfFirst, steward } = await testData.createProject();
    const { project: newestOfFirst } = await testData.createProject({
      steward,
    });
    const { project: ofSecond } = await testData.createProject({ steward });
    const { project: ofThird } = await testData.createProject({ steward });
    const { project: withoutProcess } = await testData.createProject({
      steward,
    });

    await Promise.all([
      setProcessInstance(oldestOfFirst.id, first),
      setProcessInstance(newestOfFirst.id, first),
      setProcessInstance(ofSecond.id, second),
      setProcessInstance(ofThird.id, third),
      setCreatedAt(oldestOfFirst.id, '2003-01-01 00:00:00.000001+00'),
      setCreatedAt(ofSecond.id, '2003-01-01 00:00:00.000002+00'),
      setCreatedAt(newestOfFirst.id, '2003-01-01 00:00:00.000003+00'),
      // Newest of all, so it would lead an unfiltered page.
      setCreatedAt(withoutProcess.id, NEWER),
      setCreatedAt(ofThird.id, NEWER),
    ]);
    await setProjectStatus({
      user: steward.admin,
      projectId: ofSecond.id,
      status: 'in_progress',
    });

    const listIds = async (
      input: Omit<Parameters<typeof listProjects>[0], 'user' | 'cursor'>,
    ) => {
      const { items } = await listProjects({ user, cursor: null, ...input });
      return items.map(({ id }) => id);
    };

    expect(await listIds({ limit: 10, processInstanceIds: [first] })).toEqual([
      newestOfFirst.id,
      oldestOfFirst.id,
    ]);
    expect(
      await listIds({ limit: 10, processInstanceIds: [first, second] }),
    ).toEqual([newestOfFirst.id, ofSecond.id, oldestOfFirst.id]);
    expect(
      await listIds({
        limit: 10,
        processInstanceIds: [first, second],
        statuses: ['in_progress'],
      }),
    ).toEqual([ofSecond.id]);
    expect(
      await listIds({
        limit: 10,
        processInstanceIds: [first, second],
        statuses: ['not_started'],
      }),
    ).toEqual([newestOfFirst.id, oldestOfFirst.id]);

    const input = { user, limit: 2, processInstanceIds: [first, second] };
    const firstPage = await listProjects({ ...input, cursor: null });
    expect(firstPage.items.map(({ id }) => id)).toEqual([
      newestOfFirst.id,
      ofSecond.id,
    ]);
    expect(firstPage.items[1]).toMatchObject({ processInstanceId: second });

    const secondPage = await listProjects({ ...input, cursor: firstPage.next });
    expect(secondPage.items.map(({ id }) => id)).toEqual([oldestOfFirst.id]);
    expect(secondPage.next).toBeNull();
  });

  it('filters by a process only for a caller who may read it, through the public grant too, with no organization fallback', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const decisions = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instance, organization } = await decisions.createDecisionSetup({
      instanceCount: 1,
    });
    const { project } = await testData.createProject();
    await setProcessInstance(project.id, instance.instance.id);
    const input = {
      cursor: null,
      limit: 10,
      processInstanceIds: [instance.instance.id],
    };

    const outsider = await testData.createUser();
    await expect(
      listProjects({ ...input, user: outsider }),
    ).rejects.toBeInstanceOf(UnauthorizedError);

    // A decision owned by an organization admits that organization's admins
    // to its reads by the fallback. The filter does not.
    await db
      .update(processInstances)
      .set({ ownerProfileId: organization.profileId })
      .where(eq(processInstances.id, instance.instance.id));
    const organizationAdmin = await decisions.createMemberUser({
      organization,
      orgRoleId: ROLES.ADMIN.id,
    });
    await expect(
      listProjects({ ...input, user: organizationAdmin.user }),
    ).rejects.toBeInstanceOf(UnauthorizedError);

    await expect(
      listProjects({
        ...input,
        user: outsider,
        processInstanceIds: [randomUUID()],
      }),
    ).rejects.toBeInstanceOf(NotFoundError);

    await decisions.makeDecisionPublic(instance.profileId);
    const { items } = await listProjects({ ...input, user: outsider });
    expect(items.map(({ id }) => id)).toEqual([project.id]);
  });

  it('orders by phase in the order of the process, ties by id, across pages', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const decisions = new TestDecisionsDataManager(task.id, onTestFinished);
    const { user, instances } = await decisions.createDecisionSetup({
      instanceCount: 1,
    });
    const processInstanceId = instances[0]?.instance.id;
    if (!processInstanceId) {
      throw new Error('Expected a process instance');
    }
    await setProcessPhases(processInstanceId, [
      { id: 'build', label: 'Build' },
      { id: 'plan', label: 'Plan' },
      { id: 'done', label: 'Done' },
    ]);

    const { project: inBuildFirst, steward } = await testData.createProject();
    const created = await createProjects({ testData, steward, count: 4 });
    const [inBuildSecond, inPlan, doneFirst, doneSecond] = created.map(
      ({ project }) => project,
    );
    if (!inBuildSecond || !inPlan || !doneFirst || !doneSecond) {
      throw new Error('Expected four more projects');
    }
    const all = [inBuildFirst, inBuildSecond, inPlan, doneFirst, doneSecond];
    await Promise.all(
      all.map((project) => setProcessInstance(project.id, processInstanceId)),
    );
    await setProjectStatus({
      user: steward.admin,
      projectId: inPlan.id,
      status: 'plan',
    });
    await Promise.all(
      [doneFirst, doneSecond].map((project) =>
        setProjectStatus({
          user: steward.admin,
          projectId: project.id,
          status: 'done',
        }),
      ),
    );

    const [firstDone, secondDone] = byId([doneFirst.id, doneSecond.id]);
    expect(
      await listPages({
        user,
        limit: 2,
        orderBy: 'status',
        processInstanceIds: [processInstanceId],
      }),
    ).toEqual([
      byId([inBuildFirst.id, inBuildSecond.id]),
      [inPlan.id, firstDone],
      [secondDone],
    ]);
  });

  it('derives the kind of each phase from its place, and filters by kind in SQL, an old list with kinds and a dropped phase included', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const decisions = new TestDecisionsDataManager(task.id, onTestFinished);
    const { user, instances } = await decisions.createDecisionSetup({
      instanceCount: 1,
    });
    const processInstanceId = instances[0]?.instance.id;
    if (!processInstanceId) {
      throw new Error('Expected a process instance');
    }
    // A list stored before kinds were derived. Its kinds disagree with the
    // places of its phases, and its dropped phase is now the dropped status.
    await setProcessPhases(processInstanceId, [
      { id: 'design', label: 'Design', kind: 'complete', color: 'purple' },
      { id: 'build', label: 'Build', kind: 'not_started' },
      { id: 'stopped', label: 'Stopped', kind: 'dropped' },
      { id: 'test', label: 'Test', kind: 'in_progress' },
      { id: 'open', label: 'Open', kind: 'in_progress', color: 'green' },
    ]);

    const { project: inDesign, steward } = await testData.createProject();
    const created = await createProjects({ testData, steward, count: 5 });
    const [inBuild, inTest, inOpen, inOldDropped, dropped] = created.map(
      ({ project }) => project,
    );
    if (!inBuild || !inTest || !inOpen || !inOldDropped || !dropped) {
      throw new Error('Expected five more projects');
    }
    const all = [inDesign, inBuild, inTest, inOpen, inOldDropped, dropped];
    await Promise.all(
      all.map((project) => setProcessInstance(project.id, processInstanceId)),
    );
    for (const [project, status] of [
      [inBuild, 'build'],
      [inTest, 'test'],
      [inOpen, 'open'],
      [dropped, 'test'],
    ] as const) {
      await setProjectStatus({
        user: steward.admin,
        projectId: project.id,
        status,
      });
    }
    await db.insert(profileStatusUpdates).values([
      { profileId: inOldDropped.profileId, status: 'stopped' },
      { profileId: dropped.profileId, status: 'dropped' },
    ]);

    const { items } = await listProjects({
      user,
      cursor: null,
      limit: 10,
      orderBy: 'status',
      processInstanceIds: [processInstanceId],
    });
    const droppedStatus = {
      id: 'dropped',
      label: null,
      kind: 'dropped',
      color: null,
    };
    expect(items.map(({ id, status }) => ({ id, status }))).toEqual([
      {
        id: inDesign.id,
        status: {
          id: 'design',
          label: 'Design',
          kind: 'not_started',
          color: 'purple',
        },
      },
      {
        id: inBuild.id,
        status: {
          id: 'build',
          label: 'Build',
          kind: 'in_progress',
          color: null,
        },
      },
      {
        id: inTest.id,
        status: { id: 'test', label: 'Test', kind: 'in_progress', color: null },
      },
      {
        id: inOpen.id,
        status: { id: 'open', label: 'Open', kind: 'complete', color: 'green' },
      },
      ...byId([inOldDropped.id, dropped.id]).map((id) => ({
        id,
        status: droppedStatus,
      })),
    ]);

    const listKinds = async (
      statusKinds: NonNullable<
        Parameters<typeof listProjects>[0]['statusKinds']
      >,
    ) =>
      byId(
        (
          await listPages({
            user,
            limit: 1,
            statusKinds,
            processInstanceIds: [processInstanceId],
          })
        ).flat(),
      );

    expect(await listKinds(['not_started'])).toEqual([inDesign.id]);
    expect(await listKinds(['in_progress'])).toEqual(
      byId([inBuild.id, inTest.id]),
    );
    expect(await listKinds(['complete'])).toEqual([inOpen.id]);
    expect(await listKinds(['dropped'])).toEqual(
      byId([inOldDropped.id, dropped.id]),
    );
    expect(await listKinds(['complete', 'dropped'])).toEqual(
      byId([inOpen.id, inOldDropped.id, dropped.id]),
    );
  });

  it('reads a list of two phases as not started then complete, and orders dropped after the last phase and archived after dropped', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const decisions = new TestDecisionsDataManager(task.id, onTestFinished);
    const { user, instances } = await decisions.createDecisionSetup({
      instanceCount: 1,
    });
    const processInstanceId = instances[0]?.instance.id;
    if (!processInstanceId) {
      throw new Error('Expected a process instance');
    }
    await setProcessPhases(processInstanceId, [
      { id: 'plan', label: 'Plan' },
      { id: 'done', label: 'Done' },
    ]);

    const { project: archived, steward } = await testData.createProject();
    const created = await createProjects({ testData, steward, count: 3 });
    const [dropped, done, inPlan] = created.map(({ project }) => project);
    if (!dropped || !done || !inPlan) {
      throw new Error('Expected three more projects');
    }
    await Promise.all(
      [archived, dropped, done, inPlan].map((project) =>
        setProcessInstance(project.id, processInstanceId),
      ),
    );
    await setProjectStatus({
      user: steward.admin,
      projectId: done.id,
      status: 'done',
    });
    await db.insert(profileStatusUpdates).values([
      { profileId: dropped.profileId, status: 'dropped' },
      { profileId: archived.profileId, status: 'archived' },
    ]);

    const { items } = await listProjects({
      user,
      cursor: null,
      limit: 10,
      orderBy: 'status',
      processInstanceIds: [processInstanceId],
    });
    expect(items.map(({ id, status }) => [id, status.kind])).toEqual([
      [inPlan.id, 'not_started'],
      [done.id, 'complete'],
      [dropped.id, 'dropped'],
      [archived.id, 'archived'],
    ]);

    const listKind = async (statusKind: 'not_started' | 'complete') =>
      (
        await listProjects({
          user,
          cursor: null,
          limit: 10,
          statusKinds: [statusKind],
          processInstanceIds: [processInstanceId],
        })
      ).items.map(({ id }) => id);
    expect(await listKind('not_started')).toEqual([inPlan.id]);
    expect(await listKind('complete')).toEqual([done.id]);
  });

  it('reads the default list for an old list left with fewer than two phases', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const decisions = new TestDecisionsDataManager(task.id, onTestFinished);
    const { user, instances } = await decisions.createDecisionSetup({
      instanceCount: 1,
    });
    const processInstanceId = instances[0]?.instance.id;
    if (!processInstanceId) {
      throw new Error('Expected a process instance');
    }
    await setProcessPhases(processInstanceId, [
      { id: 'build', label: 'Build', kind: 'in_progress' },
      { id: 'dropped', label: null, kind: 'dropped' },
    ]);

    const { project: notStarted, steward } = await testData.createProject();
    const { project: inProgress } = await testData.createProject({ steward });
    await Promise.all(
      [notStarted, inProgress].map((project) =>
        setProcessInstance(project.id, processInstanceId),
      ),
    );
    await setProjectStatus({
      user: steward.admin,
      projectId: inProgress.id,
      status: 'in_progress',
    });

    const { items } = await listProjects({
      user,
      cursor: null,
      limit: 10,
      orderBy: 'status',
      processInstanceIds: [processInstanceId],
    });
    expect(items.map(({ id, status }) => ({ id, status }))).toEqual([
      {
        id: notStarted.id,
        status: {
          id: 'not_started',
          label: null,
          kind: 'not_started',
          color: null,
        },
      },
      {
        id: inProgress.id,
        status: {
          id: 'in_progress',
          label: null,
          kind: 'in_progress',
          color: null,
        },
      },
    ]);
  });

  it('orders A to Z whatever the case, ties by id, across pages', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project: alpha, steward } = await testData.createProject();
    const created = await createProjects({ testData, steward, count: 4 });
    const [betaUpper, betaLower, delta, gamma] = created.map(
      ({ project }) => project,
    );
    if (!betaUpper || !betaLower || !delta || !gamma) {
      throw new Error('Expected four more projects');
    }
    await Promise.all([
      setName(alpha.profileId, 'alpha'),
      setName(betaUpper.profileId, 'Beta'),
      setName(betaLower.profileId, 'beta'),
      setName(delta.profileId, 'Delta'),
      setName(gamma.profileId, 'gamma'),
    ]);

    const [firstBeta, secondBeta] = byId([betaUpper.id, betaLower.id]);
    expect(
      await listPages({
        user: steward.admin,
        limit: 2,
        orderBy: 'name',
        stewardProfileId: steward.profileId,
      }),
    ).toEqual([[alpha.id, firstBeta], [secondBeta, delta.id], [gamma.id]]);

    // A cursor of one order is not a position in another.
    const firstPage = await listProjects({
      user: steward.admin,
      cursor: null,
      limit: 2,
      orderBy: 'name',
      stewardProfileId: steward.profileId,
    });
    await expect(
      listProjects({
        user: steward.admin,
        cursor: firstPage.next,
        limit: 2,
        orderBy: 'status',
        stewardProfileId: steward.profileId,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});
