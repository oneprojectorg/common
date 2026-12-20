import {
  TestDecisionsDataManager,
  TestProjectsDataManager,
} from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { profiles, projects } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { UnauthorizedError } from '../../utils';
import { listProjectStewards } from './listProjectStewards';

const setName = (profileId: string, name: string) =>
  db.update(profiles).set({ name }).where(eq(profiles.id, profileId));

const setProcessInstance = (projectId: string, processInstanceId: string) =>
  db
    .update(projects)
    .set({ processInstanceId })
    .where(eq(projects.id, projectId));

describe('listProjectStewards', () => {
  it('lists each accepted steward of the matching projects once, A to Z, ties by id, across pages', async ({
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

    const { project: first, steward: bravo } = await testData.createProject();
    const { project: second, steward: alphaUpper } =
      await testData.createProject();
    // Stewards two projects of the process, and is listed once.
    const alphaLower = await testData.addSteward({ project: first });
    await testData.addSteward({ project: second, steward: alphaLower });
    await testData.addPendingSteward({ project: second });
    const { steward: outsideProcess } = await testData.createProject();

    await Promise.all([
      setProcessInstance(first.id, processInstanceId),
      setProcessInstance(second.id, processInstanceId),
      setName(bravo.profileId, `bravo ${task.id}`),
      setName(alphaUpper.profileId, `Alpha ${task.id}`),
      setName(alphaLower.profileId, `alpha ${task.id}`),
      setName(outsideProcess.profileId, `aaa ${task.id}`),
    ]);

    const ids: string[][] = [];
    let cursor: string | null = null;
    do {
      const page = await listProjectStewards({
        user,
        cursor,
        limit: 1,
        processInstanceIds: [processInstanceId],
      });
      ids.push(page.items.map(({ id }) => id));
      cursor = page.next;
    } while (cursor);

    expect(ids).toEqual([
      ...[alphaUpper.profileId, alphaLower.profileId].sort().map((id) => [id]),
      [bravo.profileId],
    ]);

    const { items } = await listProjectStewards({
      user,
      cursor: null,
      limit: 10,
      processInstanceIds: [processInstanceId],
      stewardProfileId: bravo.profileId,
    });
    // Only the projects bravo stewards count: the first, with alpha too.
    expect(items.map(({ id }) => id).sort()).toEqual(
      [alphaLower.profileId, bravo.profileId].sort(),
    );
    expect(items.find(({ id }) => id === bravo.profileId)).toMatchObject({
      name: `bravo ${task.id}`,
      type: 'org',
    });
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
      listProjectStewards({
        user: outsider,
        cursor: null,
        limit: 10,
        processInstanceIds: [processInstanceId],
      }),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });
});
