import type { ProposalTemplateSchema, SelectionPipeline } from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { ProcessStatus, processPhases } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import { createGatingCallers } from '../../../test/helpers/gating/callers';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectPassesAccessTierGate,
} from '../../../test/helpers/gating/decision';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

function expectNoRowFieldsInInstanceData(phases: object[] | undefined) {
  expect(phases?.length).toBeGreaterThan(0);
  for (const phase of phases ?? []) {
    expect(phase).not.toHaveProperty('id');
    expect(phase).not.toHaveProperty('slug');
  }
}

describe.concurrent('getDecisionBySlug', () => {
  it('should return decision profile by slug', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const { slug, profileId } = setup.instance;
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.getDecisionBySlug({ slug });

    expect(result.slug).toBe(slug);
    expect(result.type).toBe('decision');
    expect(result.id).toBe(profileId);
    expect(result.processInstance).toBeDefined();
    // The hot-path slug fetch intentionally skips proposal aggregates — list
    // views get counts from listDecisionProfiles.
    expect(result.processInstance.proposalCount).toBeUndefined();
    expect(result.processInstance.participantCount).toBeUndefined();
  });

  it('should throw error when user does not have access', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    // Create instance (creator has access by default via createInstanceFromTemplate)
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: false,
    });

    const { slug } = setup.instance;

    // Create a different user who doesn't have access to the instance
    const otherUser = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [], // Don't grant access to any instances
    });
    const caller = await createAuthenticatedCaller(otherUser.email);

    await expect(
      caller.decision.getDecisionBySlug({ slug }),
    ).rejects.toMatchObject({
      cause: { name: 'UnauthorizedError', statusCode: 403 },
    });
  });

  it('lets a signed-in user with no access view an Open process, with view-only access', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ instanceCount: 0 });
    const [openProcess, outsiderSetup] = await Promise.all([
      testData.createInstanceForProcess({
        process: setup.process,
        user: setup.user,
        name: 'Open Process',
        status: ProcessStatus.PUBLISHED,
      }),
      testData.createDecisionSetup({ instanceCount: 0 }),
    ]);

    const caller = await createAuthenticatedCaller(outsiderSetup.userEmail);
    const result = await caller.decision.getDecisionBySlug({
      slug: openProcess.slug,
    });

    expect(result.id).toBe(openProcess.profileId);
    expect(result.processInstance.access).toMatchObject({
      read: true,
      admin: false,
      update: false,
      submitProposals: false,
      vote: false,
    });
  });

  it('denies a signed-in user with no access to a Closed process or an Open draft', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ instanceCount: 0 });
    const [closedProcess, openDraft, outsiderSetup] = await Promise.all([
      testData.createInstanceForProcess({
        process: setup.process,
        user: setup.user,
        name: 'Closed Process',
        status: ProcessStatus.PUBLISHED,
        isPrivate: true,
      }),
      testData.createInstanceForProcess({
        process: setup.process,
        user: setup.user,
        name: 'Open Draft',
        status: ProcessStatus.DRAFT,
      }),
      testData.createDecisionSetup({ instanceCount: 0 }),
    ]);

    const caller = await createAuthenticatedCaller(outsiderSetup.userEmail);

    for (const slug of [closedProcess.slug, openDraft.slug]) {
      await expect(
        caller.decision.getDecisionBySlug({ slug }),
      ).rejects.toMatchObject({
        cause: { name: 'UnauthorizedError', statusCode: 403 },
      });
    }
  });

  it('follows an admin switching a process between Open and Closed', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ instanceCount: 0 });
    const [process, outsiderSetup] = await Promise.all([
      testData.createInstanceForProcess({
        process: setup.process,
        user: setup.user,
        name: 'Switched Process',
        status: ProcessStatus.PUBLISHED,
      }),
      testData.createDecisionSetup({ instanceCount: 0 }),
    ]);
    await testData.grantProfileAccess(
      process.profileId,
      setup.user.id,
      setup.userEmail,
    );
    const [adminCaller, outsiderCaller] = await Promise.all([
      createAuthenticatedCaller(setup.userEmail),
      createAuthenticatedCaller(outsiderSetup.userEmail),
    ]);
    const viewAsOutsider = () =>
      outsiderCaller.decision.getDecisionBySlug({ slug: process.slug });

    await expect(viewAsOutsider()).resolves.toMatchObject({
      id: process.profileId,
    });

    await adminCaller.decision.updateDecisionInstance({
      instanceId: process.instance.id,
      config: { isPrivate: true },
    });
    await expect(viewAsOutsider()).rejects.toMatchObject({
      cause: { name: 'UnauthorizedError', statusCode: 403 },
    });

    await adminCaller.decision.updateDecisionInstance({
      instanceId: process.instance.id,
      config: { isPrivate: false },
    });
    await expect(viewAsOutsider()).resolves.toMatchObject({
      id: process.profileId,
    });
  });

  it('lets a member of a Closed process view it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ instanceCount: 0 });
    const closedProcess = await testData.createInstanceForProcess({
      process: setup.process,
      user: setup.user,
      name: 'Closed Process',
      status: ProcessStatus.PUBLISHED,
      isPrivate: true,
    });
    await testData.grantProfileAccess(
      closedProcess.profileId,
      setup.user.id,
      setup.userEmail,
    );

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getDecisionBySlug({
      slug: closedProcess.slug,
    });

    expect(result.id).toBe(closedProcess.profileId);
  });

  it('denies an Open process to callers who are not signed in to an account', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ instanceCount: 0 });
    const openProcess = await testData.createInstanceForProcess({
      process: setup.process,
      user: setup.user,
      name: 'Open Process',
      status: ProcessStatus.PUBLISHED,
    });

    const callers = createGatingCallers(onTestFinished);
    const [anonymousCaller, noJwtCaller] = await Promise.all([
      callers.anonJwt(),
      callers.noJwt(),
    ]);

    for (const caller of [anonymousCaller, noJwtCaller]) {
      await expect(
        caller.decision.getDecisionBySlug({ slug: openProcess.slug }),
      ).rejects.toMatchObject({
        cause: { name: 'UnauthorizedError', statusCode: 403 },
      });
    }
  });

  it('should throw error for non-existent slug', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 0,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.getDecisionBySlug({ slug: 'non-existent-slug' }),
    ).rejects.toMatchObject({
      cause: { name: 'UnauthorizedError', statusCode: 403 },
    });
  });

  it('should include process and owner information', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const { slug } = setup.instance;
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.getDecisionBySlug({ slug });

    expect(result.processInstance.instanceData.templateId).toBeDefined();
    expect(result.processInstance.owner).toBeDefined();
    expect(result.processInstance.owner?.id).toBe(setup.organization.profileId);
  });

  it('reflects instance updates immediately (slug-snapshot cache invalidation)', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const { slug } = setup.instance;
    const caller = await createAuthenticatedCaller(setup.userEmail);

    // Warm the slug-keyed snapshot cache, then mutate: the mutation's
    // invalidateDecisionInstance must bust the snapshot so the next read
    // serves the new name, not the warm entry.
    const before = await caller.decision.getDecisionBySlug({ slug });
    expect(before.processInstance.name).not.toBeNull();

    const newName = `Renamed ${task.id}`;
    await caller.decision.updateDecisionInstance({
      instanceId: setup.instance.instance.id,
      name: newName,
    });

    const after = await caller.decision.getDecisionBySlug({ slug });
    expect(after.processInstance.name).toBe(newName);
  });

  it('reads a null selection pipeline or proposal template on a phase row as unset', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    await db
      .update(processPhases)
      .set({ data: { selectionPipeline: null, proposalTemplate: null } })
      .where(eq(processPhases.processInstanceId, setup.instance.instance.id));

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getDecisionBySlug({
      slug: setup.instance.slug,
    });

    const phases = result.processInstance.instanceData.phases ?? [];
    expect(phases.length).toBeGreaterThan(0);
    for (const phase of phases) {
      expect(phase).not.toHaveProperty('selectionPipeline');
      expect(phase).not.toHaveProperty('proposalTemplate');
    }
  });

  it('returns each phase with its row id and profile slug, in order', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const storedPhases = await db.query.processPhases.findMany({
      where: { processInstanceId: setup.instance.instance.id },
      columns: { id: true },
      with: { profile: { columns: { name: true, slug: true } } },
      orderBy: { sortOrder: 'asc' },
    });
    await Promise.all(
      storedPhases.map(({ id }, index) =>
        db
          .update(processPhases)
          .set({ sortOrder: storedPhases.length - 1 - index })
          .where(eq(processPhases.id, id)),
      ),
    );

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getDecisionBySlug({
      slug: setup.instance.slug,
    });

    expect(storedPhases.length).toBeGreaterThan(1);
    expect(
      result.processInstance.phases.map(({ id, slug, name }) => [
        id,
        slug,
        name,
      ]),
    ).toEqual(
      [...storedPhases]
        .reverse()
        .map(({ id, profile }) => [id, profile.slug, profile.name]),
    );
    expectNoRowFieldsInInstanceData(result.processInstance.instanceData.phases);
  });

  it("returns each phase's whole selection pipeline and proposal template", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const selectionPipeline: SelectionPipeline = {
      version: '1.0.0',
      blocks: [
        {
          id: 'shortlisted',
          type: 'filter',
          condition: {
            operator: 'equals',
            left: { field: 'status' },
            right: { value: 'approved' },
          },
        },
      ],
    };
    const proposalTemplate: ProposalTemplateSchema = {
      type: 'object',
      properties: { title: { type: 'string' } },
    };
    await testData.leaveOnlyPhaseRows(setup.instance.instance.id, {
      selectionPipeline,
      proposalTemplate,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getDecisionBySlug({
      slug: setup.instance.slug,
    });

    expect(result.processInstance.phases[0]).toMatchObject({
      selectionPipeline,
      proposalTemplate,
    });
  });

  it('returns a null id and slug for phases a decision has not stored yet', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    await testData.removePhaseRows(setup.instance.instance.id);

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getDecisionBySlug({
      slug: setup.instance.slug,
    });

    expect(result.processInstance.phases.length).toBeGreaterThan(0);
    expect(
      result.processInstance.phases.map(({ id, slug, phaseId }) => [
        id,
        slug,
        phaseId,
      ]),
    ).toEqual(
      setup.instance.instance.instanceData.phases.map(({ phaseId }) => [
        null,
        null,
        phaseId,
      ]),
    );
    expectNoRowFieldsInInstanceData(result.processInstance.instanceData.phases);
  });
});

describeDecisionAccessTierGating('getDecisionBySlug', {
  noJwtNonPublic: accessTierGatingCell(
    'admits no-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.noJwt();

      await expectPassesAccessTierGate(
        caller.decision.getDecisionBySlug({ slug: instance.slug }),
      );
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'admits anon-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.anonJwt();

      await expectPassesAccessTierGate(
        caller.decision.getDecisionBySlug({ slug: instance.slug }),
      );
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'admits user-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.userJwt();

      await expectPassesAccessTierGate(
        caller.decision.getDecisionBySlug({ slug: instance.slug }),
      );
    },
  ),

  networkJwtNonPublic: accessTierGatingCell(
    'admits network-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.networkJwt(setup.userEmail);

      await expectPassesAccessTierGate(
        caller.decision.getDecisionBySlug({ slug: instance.slug }),
      );
    },
  ),
});
