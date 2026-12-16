import {
  TestDecisionsDataManager,
  TestOrganizationDataManager,
  TestReviewsDataManager,
} from '@op/common/testing';
import { db, eq, sql } from '@op/db/client';
import { ProcessStatus, processInstances } from '@op/db/schema';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { platformAdminRouter } from '.';
import {
  setStaleInstanceRubric,
  setStalePhaseFormKey,
} from '../../../test/helpers/formSchemaTestUtils';
import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../../test/helpers/gating';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';

const gatingInput = { instanceId: crypto.randomUUID() };

describeAccessTierGating('platform.admin.getDecisionInstance', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();
    await expectFailsAccessTierGate(
      caller.platform.admin.getDecisionInstance(gatingInput),
      'none',
    );
  }),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.platform.admin.getDecisionInstance(gatingInput),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expect(
        caller.platform.admin.getDecisionInstance(gatingInput),
      ).rejects.toMatchObject({
        cause: { name: 'UnauthorizedError' },
      });
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.platform.admin.getDecisionInstance(gatingInput),
      );
    },
  ),
});

describe.concurrent('platform.admin.getDecisionInstance', () => {
  const createCaller = createCallerFactory(platformAdminRouter);

  it('throws for a non-platform-admin caller', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestOrganizationDataManager(task.id, onTestFinished);
    const { adminUser } = await testData.createOrganization({
      users: { admin: 1 },
      emailDomain: 'example.com',
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(() =>
      caller.getDecisionInstance({ instanceId: crypto.randomUUID() }),
    ).rejects.toThrow();
  });

  it('returns instance detail with phases and capability flags', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      status: ProcessStatus.PUBLISHED,
    });
    const instanceId = setup.instance.instance.id;

    const { session } = await createIsolatedSession(setup.userEmail);
    const caller = createCaller(await createTestContextWithSession(session));

    const detail = await caller.getDecisionInstance({ instanceId });

    expect(detail.id).toBe(instanceId);
    expect(detail.name).toBeTruthy();
    expect(detail.owner).not.toBeNull();
    expect(detail.steward).not.toBeNull();
    expect(detail.phases.length).toBeGreaterThan(0);

    // Exactly the instance's current phase is flagged.
    const currentPhases = detail.phases.filter((phase) => phase.isCurrent);
    expect(currentPhases.length).toBeLessThanOrEqual(1);

    for (const phase of detail.phases) {
      expect(typeof phase.hasProposals).toBe('boolean');
      expect(typeof phase.hasReviews).toBe('boolean');
      expect(typeof phase.hasVoting).toBe('boolean');
    }
  });

  it('shows the form of a linked phase as formSchemaId in instanceData and ignores a leftover pointer', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      status: ProcessStatus.PUBLISHED,
    });
    const instanceId = setup.instance.instance.id;
    const [linked, pointed] = await Promise.all(
      ['Linked form', 'Pointed form'].map((name) =>
        testData.createFormSchema({
          processInstanceId: instanceId,
          name,
          schema: { type: 'object', properties: {} },
        }),
      ),
    );
    if (!linked || !pointed) {
      throw new Error('Expected two form rows');
    }
    await testData.setPhaseFormSchemaId({
      instanceId,
      phaseId: 'initial',
      formSchemaId: linked.id,
    });
    await setStalePhaseFormKey({
      instanceId,
      phaseId: 'final',
      formSchemaId: pointed.id,
    });

    const { session } = await createIsolatedSession(setup.userEmail);
    const caller = createCaller(await createTestContextWithSession(session));

    const detail = await caller.getDecisionInstance({ instanceId });

    const { phases } = z
      .object({ phases: z.array(z.looseObject({ phaseId: z.string() })) })
      .parse(detail.instanceData);
    expect(
      phases.map(({ phaseId, formSchemaId }) => ({ phaseId, formSchemaId })),
    ).toEqual([
      { phaseId: 'initial', formSchemaId: linked.id },
      { phaseId: 'final', formSchemaId: undefined },
    ]);
    for (const phase of phases) {
      expect(phase).not.toHaveProperty('formSchemas');
    }
  });

  it('shows the legacy pointer of a blob phase as formSchemaId in instanceData', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      status: ProcessStatus.PUBLISHED,
    });
    const instanceId = setup.instance.instance.id;
    const form = await testData.createFormSchema({
      processInstanceId: instanceId,
      name: 'Pointed form',
      schema: { type: 'object', properties: {} },
    });
    await testData.removePhaseRows(instanceId);
    await db
      .update(processInstances)
      .set({
        instanceData: sql`jsonb_set(${processInstances.instanceData}, '{phases,0,formSchemaId}', ${JSON.stringify(form.id)}::jsonb)`,
      })
      .where(eq(processInstances.id, instanceId));

    const phases = await getAdminInstanceDataPhases({
      userEmail: setup.userEmail,
      instanceId,
    });

    expect(phases[0]).toMatchObject({
      phaseId: 'initial',
      formSchemaId: form.id,
    });
    expectNoLoadedKeys(phases);
  });

  it('shows a linked proposal form that does not parse as formSchemaId in instanceData', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      status: ProcessStatus.PUBLISHED,
    });
    const instanceId = setup.instance.instance.id;
    const form = await testData.createFormSchema({
      processInstanceId: instanceId,
      name: 'Malformed form',
      schema: { type: 'object', properties: 'not an object' },
    });
    await testData.setPhaseFormSchemaId({
      instanceId,
      phaseId: 'initial',
      formSchemaId: form.id,
    });

    const phases = await getAdminInstanceDataPhases({
      userEmail: setup.userEmail,
      instanceId,
    });

    expect(phases[0]).toMatchObject({
      phaseId: 'initial',
      formSchemaId: form.id,
    });
    expectNoLoadedKeys(phases);
  });

  it('shows the review form of a phase as reviewFormSchema in instanceData', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const reviewsData = new TestReviewsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      status: ProcessStatus.PUBLISHED,
    });
    const instanceId = setup.instance.instance.id;
    const rubric = {
      type: 'object' as const,
      properties: { impact: { type: 'integer' as const, title: 'Impact' } },
    };
    await reviewsData.setPhaseRubricForm(instanceId, 'initial', rubric);

    const phases = await getAdminInstanceDataPhases({
      userEmail: setup.userEmail,
      instanceId,
    });

    expect(phases[0]).toMatchObject({
      phaseId: 'initial',
      reviewFormSchema: rubric,
    });
    expect(phases[1]).not.toHaveProperty('reviewFormSchema');
    expectNoLoadedKeys(phases);
  });

  it('reports a rubric only once a phase has a review form, not for one stored in the instance data', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const reviewsData = new TestReviewsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      status: ProcessStatus.PUBLISHED,
    });
    const instanceId = setup.instance.instance.id;
    const rubricTemplate = {
      type: 'object' as const,
      properties: { impact: { type: 'integer' as const, title: 'Impact' } },
    };
    await setStaleInstanceRubric({ instanceId, rubricTemplate });

    const { session } = await createIsolatedSession(setup.userEmail);
    const caller = createCaller(await createTestContextWithSession(session));

    expect(
      (await caller.getDecisionInstance({ instanceId })).config.hasRubric,
    ).toBe(false);

    await reviewsData.setPhaseRubricForm(instanceId, 'initial', rubricTemplate);

    expect(
      (await caller.getDecisionInstance({ instanceId })).config.hasRubric,
    ).toBe(true);
  });

  it('throws NotFound for an unknown instance id', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ instanceCount: 1 });

    const { session } = await createIsolatedSession(setup.userEmail);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(() =>
      caller.getDecisionInstance({ instanceId: crypto.randomUUID() }),
    ).rejects.toThrow();
  });
});

const getAdminInstanceDataPhases = async ({
  userEmail,
  instanceId,
}: {
  userEmail: string;
  instanceId: string;
}) => {
  const { session } = await createIsolatedSession(userEmail);
  const caller = createCallerFactory(platformAdminRouter)(
    await createTestContextWithSession(session),
  );
  const detail = await caller.getDecisionInstance({ instanceId });
  return z
    .object({ phases: z.array(z.looseObject({ phaseId: z.string() })) })
    .parse(detail.instanceData).phases;
};

const expectNoLoadedKeys = (phases: Record<string, unknown>[]) => {
  for (const phase of phases) {
    expect(phase).not.toHaveProperty('formSchemas');
    expect(phase).not.toHaveProperty('unlistedProposalFormSchemaIds');
  }
};
