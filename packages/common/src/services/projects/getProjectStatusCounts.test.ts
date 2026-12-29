import {
  TestDecisionsDataManager,
  TestProjectsDataManager,
} from '@op/common/testing';
import { db, eq, sql } from '@op/db/client';
import {
  processInstances,
  profileStatusUpdates,
  projects,
} from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { UnauthorizedError } from '../../utils';
import { getProjectStatusCounts } from './getProjectStatusCounts';
import { setProjectStatus } from './setProjectStatus';

const setProcessInstance = (projectId: string, processInstanceId: string) =>
  db
    .update(projects)
    .set({ processInstanceId })
    .where(eq(projects.id, projectId));

const setProcessPhases = (processInstanceId: string, phases: unknown) =>
  db
    .update(processInstances)
    .set({
      instanceData: sql`jsonb_set(coalesce(${processInstances.instanceData}, '{}'::jsonb), '{config}', coalesce(${processInstances.instanceData} -> 'config', '{}'::jsonb) || jsonb_build_object('projectPhases', ${JSON.stringify(phases)}::jsonb))`,
    })
    .where(eq(processInstances.id, processInstanceId));

const byStatus = (items: { status: string }[]) =>
  [...items].sort((a, b) => a.status.localeCompare(b.status));

describe('getProjectStatusCounts', () => {
  it('counts the projects of a process per status, those on hold and those overdue, with the steward filter', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const decisions = new TestDecisionsDataManager(task.id, onTestFinished);
    const { user, instances } = await decisions.createDecisionSetup({
      instanceCount: 2,
    });
    const [processInstanceId, otherProcessInstanceId] = instances.map(
      ({ instance }) => instance.id,
    );
    if (!processInstanceId || !otherProcessInstanceId) {
      throw new Error('Expected two process instances');
    }

    const { project: notStarted, steward } = await testData.createProject();
    const { project: onHold } = await testData.createProject({ steward });
    const { project: inProgress, steward: otherSteward } =
      await testData.createProject();
    const { project: ofOtherProcess } = await testData.createProject({
      steward,
    });

    await Promise.all([
      setProcessInstance(notStarted.id, processInstanceId),
      setProcessInstance(onHold.id, processInstanceId),
      setProcessInstance(inProgress.id, processInstanceId),
      setProcessInstance(ofOtherProcess.id, otherProcessInstanceId),
      db
        .insert(profileStatusUpdates)
        .values({ profileId: onHold.profileId, status: 'on_hold' }),
      db
        .update(projects)
        .set({ nextUpdateDueOn: '2020-01-01' })
        .where(eq(projects.id, onHold.id)),
    ]);
    await setProjectStatus({
      user: otherSteward.admin,
      projectId: inProgress.id,
      status: 'in_progress',
    });

    const { items } = await getProjectStatusCounts({
      user,
      processInstanceIds: [processInstanceId],
    });
    expect(byStatus(items)).toEqual([
      {
        status: 'in_progress',
        projectCount: 1,
        onHoldProjectCount: 0,
        overdueProjectCount: 0,
      },
      {
        status: 'not_started',
        projectCount: 2,
        onHoldProjectCount: 1,
        overdueProjectCount: 1,
      },
    ]);

    const stewardCounts = await getProjectStatusCounts({
      user,
      processInstanceIds: [processInstanceId],
      stewardProfileId: otherSteward.profileId,
    });
    expect(stewardCounts.items).toEqual([
      {
        status: 'in_progress',
        projectCount: 1,
        onHoldProjectCount: 0,
        overdueProjectCount: 0,
      },
    ]);
  });

  it('counts dropped as its own status beside the phases of a custom list, an old dropped phase included', async ({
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
      { id: 'design', label: 'Design' },
      { id: 'stopped', label: 'Stopped', kind: 'dropped' },
      { id: 'build', label: 'Build' },
      { id: 'open', label: 'Open', color: 'green' },
    ]);

    const { project: inDesign, steward } = await testData.createProject();
    const { project: inBuild } = await testData.createProject({ steward });
    const { project: dropped } = await testData.createProject({ steward });
    const { project: droppedOnHold } = await testData.createProject({
      steward,
    });
    const { project: inOldDropped } = await testData.createProject({
      steward,
    });
    await Promise.all(
      [inDesign, inBuild, dropped, droppedOnHold, inOldDropped].map((project) =>
        setProcessInstance(project.id, processInstanceId),
      ),
    );
    await setProjectStatus({
      user: steward.admin,
      projectId: inBuild.id,
      status: 'build',
    });
    for (const [profileId, status] of [
      [dropped.profileId, 'build'],
      [dropped.profileId, 'dropped'],
      [droppedOnHold.profileId, 'on_hold'],
      [droppedOnHold.profileId, 'dropped'],
      [inOldDropped.profileId, 'stopped'],
    ] as const) {
      await db.insert(profileStatusUpdates).values({ profileId, status });
    }

    const { items } = await getProjectStatusCounts({
      user,
      processInstanceIds: [processInstanceId],
    });
    expect(byStatus(items)).toEqual([
      {
        status: 'build',
        projectCount: 1,
        onHoldProjectCount: 0,
        overdueProjectCount: 0,
      },
      {
        status: 'design',
        projectCount: 1,
        onHoldProjectCount: 0,
        overdueProjectCount: 0,
      },
      {
        status: 'dropped',
        projectCount: 3,
        onHoldProjectCount: 0,
        overdueProjectCount: 0,
      },
    ]);
  });

  it('counts the two phases of a list of two, and dropped beside them', async ({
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

    const { project: inPlan, steward } = await testData.createProject();
    const { project: done } = await testData.createProject({ steward });
    const { project: dropped } = await testData.createProject({ steward });
    await Promise.all(
      [inPlan, done, dropped].map((project) =>
        setProcessInstance(project.id, processInstanceId),
      ),
    );
    await setProjectStatus({
      user: steward.admin,
      projectId: done.id,
      status: 'done',
    });
    await db
      .insert(profileStatusUpdates)
      .values({ profileId: dropped.profileId, status: 'dropped' });

    const { items } = await getProjectStatusCounts({
      user,
      processInstanceIds: [processInstanceId],
    });
    expect(byStatus(items)).toEqual([
      {
        status: 'done',
        projectCount: 1,
        onHoldProjectCount: 0,
        overdueProjectCount: 0,
      },
      {
        status: 'dropped',
        projectCount: 1,
        onHoldProjectCount: 0,
        overdueProjectCount: 0,
      },
      {
        status: 'plan',
        projectCount: 1,
        onHoldProjectCount: 0,
        overdueProjectCount: 0,
      },
    ]);
  });

  it('refuses a process the caller may not read', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const decisions = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instances } = await decisions.createDecisionSetup({
      instanceCount: 1,
    });
    const processInstanceId = instances[0]?.instance.id;
    if (!processInstanceId) {
      throw new Error('Expected a process instance');
    }
    const outsider = await testData.createUser();

    await expect(
      getProjectStatusCounts({
        user: outsider,
        processInstanceIds: [processInstanceId],
      }),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });
});
