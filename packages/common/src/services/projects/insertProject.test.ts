import {
  TestDecisionsDataManager,
  TestProjectsDataManager,
} from '@op/common/testing';
import { db } from '@op/db/client';
import { describe, expect, it } from 'vitest';

import { insertProject } from './insertProject';

describe.concurrent('insertProject', () => {
  it('links the project to the process instance it is given', async ({
    task,
    onTestFinished,
  }) => {
    const decisions = new TestDecisionsDataManager(task.id, onTestFinished);
    const projects = new TestProjectsDataManager(task.id, onTestFinished);
    const { instance } = await decisions.createDecisionSetup({
      instanceCount: 1,
    });
    const creator = await projects.createUser();

    const project = await db.transaction((tx) =>
      insertProject({
        tx,
        user: creator,
        name: 'From a decision',
        processInstanceId: instance.instance.id,
      }),
    );
    projects.trackProject(project);

    expect(project.processInstanceId).toBe(instance.instance.id);
    const stored = await db.query.projects.findFirst({
      where: { id: project.id },
      columns: { processInstanceId: true },
    });
    expect(stored?.processInstanceId).toBe(instance.instance.id);
  });

  it('starts a project from scratch without a process instance', async ({
    task,
    onTestFinished,
  }) => {
    const projects = new TestProjectsDataManager(task.id, onTestFinished);
    const creator = await projects.createUser();

    const project = await db.transaction((tx) =>
      insertProject({ tx, user: creator, name: 'From scratch' }),
    );
    projects.trackProject(project);

    const stored = await db.query.projects.findFirst({
      where: { id: project.id },
      columns: { processInstanceId: true },
    });
    expect(project.processInstanceId).toBeNull();
    expect(stored?.processInstanceId).toBeNull();
  });
});
