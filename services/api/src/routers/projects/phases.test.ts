import {
  TestDecisionsDataManager,
  TestProjectsDataManager,
  defaultProjectStatus,
} from '@op/common/testing';
import { mockCapture } from '@op/common/testing/mocks/posthog';
import { db, eq, sql } from '@op/db/client';
import {
  processInstances,
  profileStatusUpdates,
  projects,
} from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

type TestContext = {
  task: { id: string };
  onTestFinished: (fn: () => Promise<void> | void) => void;
};

const customPhases = [
  { id: 'not_started', label: 'Planning', color: null },
  { id: 'a1b2c3d4', label: 'Design', color: 'purple' },
  { id: 'e5f6a7b8', label: 'Construction', color: null },
  { id: 'complete', label: 'Open', color: 'green' },
] as const;

/** {@link customPhases} as the API returns them, each with the kind of its place. */
const customPhaseStatuses = [
  { ...customPhases[0], kind: 'not_started' },
  { ...customPhases[1], kind: 'in_progress' },
  { ...customPhases[2], kind: 'in_progress' },
  { ...customPhases[3], kind: 'complete' },
];

const updateInput = () => ({
  processInstanceId: randomUUID(),
  phases: [...customPhases],
});

describeAccessTierGating('projects.updatePhases', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(
        caller.projects.updatePhases(updateInput()),
        'none',
      );
    },
  ),
  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.projects.updatePhases(updateInput()),
        'anon',
      );
    },
  ),
  userJwt: accessTierGatingCell(
    'rejects user-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.projects.updatePhases(updateInput()),
        'user',
      );
    },
  ),
  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.projects.updatePhases(updateInput()),
      );
    },
  ),
});

/** A process whose admin is the setup user, and a project of it. */
const createProcessProject = async ({ task, onTestFinished }: TestContext) => {
  const decisions = new TestDecisionsDataManager(task.id, onTestFinished);
  const testData = new TestProjectsDataManager(task.id, onTestFinished);
  const setup = await decisions.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const instanceId = setup.instance.instance.id;
  const { project, steward } = await testData.createProject();
  await attachToProcess({ projectId: project.id, instanceId });
  const [processAdmin, stewardAdmin] = await Promise.all([
    createAuthenticatedCaller(setup.userEmail),
    createAuthenticatedCaller(steward.admin.email ?? ''),
  ]);

  return { testData, instanceId, project, steward, processAdmin, stewardAdmin };
};

const attachToProcess = ({
  projectId,
  instanceId,
}: {
  projectId: string;
  instanceId: string;
}) =>
  db
    .update(projects)
    .set({ processInstanceId: instanceId })
    .where(eq(projects.id, projectId));

describe.concurrent('project phases of a process', () => {
  it('gives the default list until the process saves its own, then the saved list', async (context) => {
    const { instanceId, processAdmin, stewardAdmin } =
      await createProcessProject(context);

    expect(
      await processAdmin.projects.getPhases({ processInstanceId: instanceId }),
    ).toEqual({
      phases: [
        defaultProjectStatus('not_started'),
        defaultProjectStatus('in_progress'),
        defaultProjectStatus('complete'),
      ],
    });

    // An old client still sends a kind; the place of the phase decides it.
    const saved = await processAdmin.projects.updatePhases({
      processInstanceId: instanceId,
      phases: customPhases.map((phase) => ({ ...phase, kind: 'dropped' })),
    });

    expect(saved).toEqual({ phases: customPhaseStatuses });
    expect(
      await processAdmin.projects.getPhases({ processInstanceId: instanceId }),
    ).toEqual({ phases: customPhaseStatuses });
    await expect(
      stewardAdmin.projects.updatePhases({
        processInstanceId: instanceId,
        phases: [...customPhases],
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });
  });

  it('moves a project through custom phases, and refuses an id outside its list', async (context) => {
    const { instanceId, project, processAdmin, stewardAdmin } =
      await createProcessProject(context);
    await processAdmin.projects.updatePhases({
      processInstanceId: instanceId,
      phases: [...customPhases],
    });

    const moved = await stewardAdmin.projects.setStatus({
      projectId: project.id,
      status: 'a1b2c3d4',
    });

    const design = customPhaseStatuses[1];
    expect(moved.status).toEqual(design);
    expect(
      await stewardAdmin.projects.get({ slug: project.slug }),
    ).toMatchObject({
      phases: customPhaseStatuses,
      status: design,
      phase: design,
    });
    // `in_progress` is a default id that this list does not have.
    await expect(
      stewardAdmin.projects.setStatus({
        projectId: project.id,
        status: 'in_progress',
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 400 } });
  });

  it('keeps a default phase saved with no label untranslated, and refuses no label for a custom phase', async (context) => {
    const { instanceId, processAdmin } = await createProcessProject(context);
    await processAdmin.projects.updatePhases({
      processInstanceId: instanceId,
      phases: [
        { id: 'not_started', label: null },
        { id: 'a1b2c3d4', label: 'Design' },
        { id: 'complete', label: null },
      ],
    });

    expect(
      await processAdmin.projects.getPhases({ processInstanceId: instanceId }),
    ).toEqual({
      phases: [
        defaultProjectStatus('not_started'),
        {
          id: 'a1b2c3d4',
          label: 'Design',
          kind: 'in_progress',
          color: null,
        },
        defaultProjectStatus('complete'),
      ],
    });
    await expect(
      processAdmin.projects.updatePhases({
        processInstanceId: instanceId,
        phases: [
          { id: 'not_started', label: null },
          { id: 'a1b2c3d4', label: null },
        ],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('refuses on hold, dropped and archived as phase ids, and fewer than two phases', async (context) => {
    const { instanceId, processAdmin } = await createProcessProject(context);

    for (const reservedId of ['on_hold', 'dropped', 'archived']) {
      await expect(
        processAdmin.projects.updatePhases({
          processInstanceId: instanceId,
          phases: [{ id: reservedId, label: 'Paused' }, ...customPhases],
        }),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }
    await expect(
      processAdmin.projects.updatePhases({
        processInstanceId: instanceId,
        phases: [customPhases[0]],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('refuses to remove a phase a project has or had, with the count, and refuses a reorder that changes the kind of a phase a project is at', async (context) => {
    const { instanceId, project, processAdmin, stewardAdmin } =
      await createProcessProject(context);
    await processAdmin.projects.updatePhases({
      processInstanceId: instanceId,
      phases: [...customPhases],
    });
    await stewardAdmin.projects.setStatus({
      projectId: project.id,
      status: 'a1b2c3d4',
    });
    await stewardAdmin.projects.setStatus({
      projectId: project.id,
      status: 'e5f6a7b8',
    });

    // Design is a phase the project had.
    await expect(
      processAdmin.projects.updatePhases({
        processInstanceId: instanceId,
        phases: customPhases.filter(({ id }) => id !== 'a1b2c3d4'),
      }),
    ).rejects.toMatchObject({
      cause: {
        statusCode: 409,
        details: { reason: 'phase_in_use', projectCount: 1 },
      },
    });

    const renamed = customPhases.map((phase) =>
      phase.id === 'e5f6a7b8' ? { ...phase, label: 'Building' } : phase,
    );
    const [first, design, building] = renamed;
    // Without the unused `complete` phase, the project's phase would be last,
    // so the project would be done.
    await expect(
      processAdmin.projects.updatePhases({
        processInstanceId: instanceId,
        phases: [design, first, building].filter(
          (phase) => phase !== undefined,
        ),
      }),
    ).rejects.toMatchObject({
      cause: {
        statusCode: 409,
        details: {
          reason: 'phase_kind_in_use',
          projectCount: 1,
          phaseId: 'e5f6a7b8',
        },
      },
    });

    // The project's phase stays between the first and the last. Design and
    // Planning change kind, but no project is at them now.
    await processAdmin.projects.updatePhases({
      processInstanceId: instanceId,
      phases: [design, building, first].filter((phase) => phase !== undefined),
    });

    expect(
      (await stewardAdmin.projects.get({ slug: project.slug })).status,
    ).toEqual({
      id: 'e5f6a7b8',
      label: 'Building',
      kind: 'in_progress',
      color: null,
    });
  });

  it('refuses to move the first phase while a project with no status update is in it, and to add a phase after the last while a project is done', async (context) => {
    const { instanceId, project, processAdmin, stewardAdmin } =
      await createProcessProject(context);
    await processAdmin.projects.updatePhases({
      processInstanceId: instanceId,
      phases: [...customPhases],
    });
    const [planning, design, construction, open] = customPhases;

    await expect(
      processAdmin.projects.updatePhases({
        processInstanceId: instanceId,
        phases: [design, planning, construction, open],
      }),
    ).rejects.toMatchObject({
      cause: {
        statusCode: 409,
        details: {
          reason: 'phase_kind_in_use',
          projectCount: 1,
          phaseId: 'not_started',
        },
      },
    });

    await stewardAdmin.projects.setStatus({
      projectId: project.id,
      status: 'complete',
    });
    await expect(
      processAdmin.projects.updatePhases({
        processInstanceId: instanceId,
        phases: [
          ...customPhases,
          { id: 'f9e8d7c6', label: 'Handed over', color: null },
        ],
      }),
    ).rejects.toMatchObject({
      cause: {
        statusCode: 409,
        details: {
          reason: 'phase_kind_in_use',
          projectCount: 1,
          phaseId: 'complete',
        },
      },
    });
    // A phase before the last keeps every kind.
    await processAdmin.projects.updatePhases({
      processInstanceId: instanceId,
      phases: [
        planning,
        design,
        construction,
        { id: 'f9e8d7c6', label: 'Handed over', color: null },
        open,
      ],
    });
  });

  it('treats a project at a dropped phase of an old list as dropped: no hold, no second drop, and a move takes it back up', async (context) => {
    const { instanceId, project, stewardAdmin } =
      await createProcessProject(context);
    await db
      .update(processInstances)
      .set({
        instanceData: sql`jsonb_set(coalesce(${processInstances.instanceData}, '{}'::jsonb), '{config}', coalesce(${processInstances.instanceData} -> 'config', '{}'::jsonb) || ${JSON.stringify(
          {
            projectPhases: [
              { id: 'design', label: 'Design', kind: 'not_started' },
              { id: 'build', label: 'Build', kind: 'in_progress' },
              { id: 'stopped', label: 'Stopped', kind: 'dropped' },
              { id: 'open', label: 'Open', kind: 'complete' },
            ],
          },
        )}::jsonb)`,
      })
      .where(eq(processInstances.id, instanceId));
    await db
      .insert(profileStatusUpdates)
      .values({ profileId: project.profileId, status: 'stopped' });
    const update = await stewardAdmin.posts.createPost({
      content: 'Still stopped.',
      profileId: project.profileId,
    });

    expect(
      (await stewardAdmin.projects.get({ slug: project.slug })).status,
    ).toEqual(defaultProjectStatus('dropped'));
    for (const status of ['on_hold', 'dropped']) {
      await expect(
        stewardAdmin.projects.setStatus({
          projectId: project.id,
          status,
          postId: update.id,
        }),
      ).rejects.toMatchObject({ cause: { statusCode: 409 } });
    }
    expect(
      (
        await stewardAdmin.projects.setStatus({
          projectId: project.id,
          status: 'build',
          postId: update.id,
        })
      ).status,
    ).toEqual({
      id: 'build',
      label: 'Build',
      kind: 'in_progress',
      color: null,
    });
  });

  it('refuses to remove the first phase while a project with no status update is in it', async (context) => {
    const { instanceId, processAdmin } = await createProcessProject(context);

    await expect(
      processAdmin.projects.updatePhases({
        processInstanceId: instanceId,
        phases: customPhases.filter(({ id }) => id !== 'not_started'),
      }),
    ).rejects.toMatchObject({
      cause: {
        statusCode: 409,
        details: { reason: 'phase_in_use', projectCount: 1 },
      },
    });
  });

  it('filters by kind across two processes with different lists, and by phase id inside one', async (context) => {
    const first = await createProcessProject(context);
    const decisions = new TestDecisionsDataManager(
      context.task.id,
      context.onTestFinished,
    );
    const secondSetup = await decisions.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const secondInstanceId = secondSetup.instance.instance.id;
    const { project: secondProject } = await first.testData.createProject({
      steward: first.steward,
    });
    await attachToProcess({
      projectId: secondProject.id,
      instanceId: secondInstanceId,
    });
    const { project: scratchProject } = await first.testData.createProject({
      steward: first.steward,
    });

    await first.processAdmin.projects.updatePhases({
      processInstanceId: first.instanceId,
      phases: [...customPhases],
    });
    await Promise.all([
      first.stewardAdmin.projects.setStatus({
        projectId: first.project.id,
        status: 'e5f6a7b8',
      }),
      // The second process keeps the default list.
      first.stewardAdmin.projects.setStatus({
        projectId: secondProject.id,
        status: 'in_progress',
      }),
    ]);

    const listIds = async (
      input: Omit<
        Parameters<typeof first.stewardAdmin.projects.list>[0],
        'stewardProfileId'
      >,
    ) => {
      const { items } = await first.stewardAdmin.projects.list({
        stewardProfileId: first.steward.profileId,
        ...input,
      });
      return items.map(({ id }) => id);
    };

    expect(await listIds({ statusKinds: ['in_progress'] })).toEqual([
      secondProject.id,
      first.project.id,
    ]);
    expect(await listIds({ statusKinds: ['not_started'] })).toEqual([
      scratchProject.id,
    ]);
    expect(
      await listIds({
        statusKinds: ['in_progress', 'not_started'],
        limit: 1,
      }),
    ).toEqual([scratchProject.id]);
    expect(await listIds({ statuses: ['e5f6a7b8'] })).toEqual([
      first.project.id,
    ]);
    expect(
      await first.processAdmin.projects.list({
        processInstanceIds: [first.instanceId],
        statuses: ['a1b2c3d4'],
      }),
    ).toEqual({ items: [], next: null, total: 0 });
  });

  it('restores an archived project to its custom phase', async (context) => {
    const { instanceId, project, processAdmin, stewardAdmin } =
      await createProcessProject(context);
    await processAdmin.projects.updatePhases({
      processInstanceId: instanceId,
      phases: [...customPhases],
    });
    await stewardAdmin.projects.setStatus({
      projectId: project.id,
      status: 'e5f6a7b8',
    });
    const reason = await stewardAdmin.posts.createPost({
      content: 'Paused for good.',
      profileId: project.profileId,
    });
    await stewardAdmin.projects.setStatus({
      projectId: project.id,
      status: 'archived',
      postId: reason.id,
    });

    expect(
      (await stewardAdmin.projects.restore({ projectId: project.id })).status,
    ).toEqual(customPhaseStatuses[2]);
  });
});

// Not concurrent: each test's `beforeEach` clears the PostHog mock.
describe('project phases analytics', () => {
  it('sends project_phases_changed with ids and counts only', async (context) => {
    const { instanceId, processAdmin } = await createProcessProject(context);
    await processAdmin.projects.updatePhases({
      processInstanceId: instanceId,
      phases: [...customPhases],
    });

    await vi.waitFor(() =>
      expect(mockCapture).toHaveBeenCalledWith(
        expect.objectContaining({
          event: 'project_phases_changed',
          properties: {
            process_instance_id: instanceId,
            phase_count: 4,
            added_count: 2,
            // The default `in_progress` phase.
            removed_count: 1,
            // Each default phase that now has its own label.
            renamed_count: 2,
            recolored_count: 1,
          },
        }),
      ),
    );
  });
});
