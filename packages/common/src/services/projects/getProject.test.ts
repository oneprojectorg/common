import {
  TestProfileUserDataManager,
  TestProjectsDataManager,
  defaultProjectStatus,
} from '@op/common/testing';
import { EntityType } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { NotFoundError } from '../../utils';
import { getProject } from './getProject';
import { resolveProjectPhases } from './projectPhases';

describe.concurrent('getProject', () => {
  it('returns the project with its stewards and tells a steward Admin they may manage it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject({
      data: { description: 'A description.' },
    });

    const result = await getProject({
      slug: project.slug,
      user: steward.admin,
    });

    expect(result).toEqual({
      ...project,
      phases: resolveProjectPhases(null),
      phase: defaultProjectStatus('not_started'),
      phaseUpdatedAt: null,
      phaseReachedDates: {},
      previousPhase: null,
      archive: null,
      statusReason: null,
      answerableStewardProfileIds: [],
      updateAuthorProfileIds: [steward.profileId],
      process: null,
      proposals: [],
      updateCount: 0,
      lastUpdatedAt: null,
      creators: [
        expect.objectContaining({ id: steward.profileId, type: 'org' }),
      ],
      access: {
        update: true,
        delete: true,
        admin: true,
        setUpdateCadence: true,
      },
    });
    expect(result.stewards).toEqual([
      expect.objectContaining({ id: steward.profileId, type: EntityType.ORG }),
    ]);
  });

  it('lets a steward Member and a non-member read the project but offers them no action', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, outsider] = await Promise.all([
      testData.createProject(),
      testData.createUser(),
    ]);

    for (const user of [steward.member, outsider]) {
      const result = await getProject({ slug: project.slug, user });

      expect(result.id).toBe(project.id);
      expect(result.access).toEqual({
        update: false,
        delete: false,
        admin: false,
        setUpdateCadence: false,
      });
    }
  });

  it('tells an Admin of an asked organization which pending stewardships they may answer', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const [asked, other] = await Promise.all([
      testData.addPendingSteward({ project }),
      testData.addPendingSteward({ project }),
    ]);

    const [askedAdmin, askedMember, projectAdmin] = await Promise.all(
      [asked.admin, asked.member, steward.admin].map((user) =>
        getProject({ slug: project.slug, user }),
      ),
    );

    expect(askedAdmin.answerableStewardProfileIds).toEqual([asked.profileId]);
    expect(askedAdmin.access.admin).toBe(false);
    // The asked Admin sees the pending rows, so the page can show the ask.
    expect(askedAdmin.stewards.map(({ id }) => id)).toEqual(
      expect.arrayContaining([asked.profileId, other.profileId]),
    );
    expect(askedMember.answerableStewardProfileIds).toEqual([]);
    expect(projectAdmin.answerableStewardProfileIds).toEqual([]);
  });

  it('treats a slug that names no project as not found', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const user = await testData.createUser();

    await expect(
      getProject({ slug: `no-such-project-${task.id}`, user }),
    ).rejects.toThrow(NotFoundError);
  });

  it('treats the slug of a profile that is not a project as not found', async ({
    task,
    onTestFinished,
  }) => {
    const profiles = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await profiles.createProfile({
      type: EntityType.ORG,
    });

    await expect(
      getProject({ slug: profile.slug, user: { id: adminUser.authUserId } }),
    ).rejects.toThrow(NotFoundError);
  });
});
