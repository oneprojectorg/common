import {
  TestDecisionsDataManager,
  TestProjectsDataManager,
} from '@op/common/testing';
import { db } from '@op/db/client';
import { profileStewards } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { ValidationError } from '../../utils';
import { insertProject } from './insertProject';

describe.concurrent('insertProject', () => {
  it('links the project to the process instance it is given', async ({
    task,
    onTestFinished,
  }) => {
    const decisions = new TestDecisionsDataManager(task.id, onTestFinished);
    const projects = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ instance }, steward] = await Promise.all([
      decisions.createDecisionSetup({ instanceCount: 1 }),
      projects.createStewardOrganization(),
    ]);

    const project = await db.transaction((tx) =>
      insertProject({
        tx,
        stewardProfileIds: [steward.profileId],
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
    const steward = await projects.createStewardOrganization();

    const project = await db.transaction((tx) =>
      insertProject({
        tx,
        stewardProfileIds: [steward.profileId],
        name: 'From scratch',
      }),
    );
    projects.trackProject(project);

    const stored = await db.query.projects.findFirst({
      where: { id: project.id },
      columns: { processInstanceId: true },
    });
    expect(project.processInstanceId).toBeNull();
    expect(stored?.processInstanceId).toBeNull();
  });

  it('writes one steward link per organization, once for a repeated id', async ({
    task,
    onTestFinished,
  }) => {
    const projects = new TestProjectsDataManager(task.id, onTestFinished);
    const [first, second] = await Promise.all([
      projects.createStewardOrganization(),
      projects.createStewardOrganization(),
    ]);

    const project = await db.transaction((tx) =>
      insertProject({
        tx,
        stewardProfileIds: [first.profileId, second.profileId, first.profileId],
        name: 'Two stewards',
      }),
    );
    projects.trackProject(project);

    expect(project.stewards.map((steward) => steward.id).sort()).toEqual(
      [first.profileId, second.profileId].sort(),
    );
  });

  it('refuses a project with no steward', async () => {
    await expect(
      db.transaction((tx) =>
        insertProject({ tx, stewardProfileIds: [], name: 'No steward' }),
      ),
    ).rejects.toThrow(ValidationError);
  });

  it('refuses a second link between the same two profiles', async ({
    task,
    onTestFinished,
  }) => {
    const projects = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await projects.createProject();

    await expect(
      db.insert(profileStewards).values({
        profileId: project.profileId,
        stewardProfileId: steward.profileId,
      }),
    ).rejects.toMatchObject({ cause: { code: '23505' } });
  });
});
