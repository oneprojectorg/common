import { cache } from '@op/cache';
import {
  type DecisionInstanceData,
  type DecisionSchemaDefinition,
  type PhaseDefinition,
  type FormJsonSchema,
  createDecisionInstance,
  resolveInstanceCreator,
  simpleVoting,
} from '@op/common';
import { MAX_PHASE_NAME_LENGTH } from '@op/common/client';
import {
  TestDecisionsDataManager,
  TestReviewsDataManager,
} from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { decisionProcesses, users } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../../test/helpers/gating/decision';
import {
  expectNothingNamed,
  expectRowsMatchPhases,
  loadInstanceData,
  loadInstancePhases,
  loadPhaseRows,
} from '../../../test/helpers/phaseTestUtils';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

const readCachedUser = ({
  authUserId,
  fresh,
}: {
  authUserId: string;
  fresh: string;
}) => cache({ type: 'user', params: [authUserId], fetch: async () => fresh });

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

/**
 * Helper to create a template (decisionProcess) in the database using the simpleVoting schema.
 * Returns the template's ID and user email which can then be used with createInstanceFromTemplate.
 *
 * Note: We insert directly into the database because the createProcess router uses the
 * legacy processSchema format, but createInstanceFromTemplate expects DecisionSchemaDefinition.
 */
async function createSimpleTemplate(
  testData: TestDecisionsDataManager,
  taskId: string,
  schemaOverrides?: Partial<DecisionSchemaDefinition>,
) {
  const schema: DecisionSchemaDefinition = {
    ...simpleVoting,
    ...schemaOverrides,
  };

  // Get a user to set as createdByProfileId
  const setup = await testData.createDecisionSetup({ instanceCount: 0 });

  // Get the user's profileId from the users table
  const [userRecord] = await db
    .select()
    .from(users)
    .where(eq(users.email, setup.userEmail));

  if (!userRecord?.profileId) {
    throw new Error('Test user must have a profileId');
  }

  // Insert directly with DecisionSchemaDefinition format
  const [template] = await db
    .insert(decisionProcesses)
    .values({
      name: `Simple Template ${taskId}`,
      description: schema.description,
      processSchema: schema,
      createdByProfileId: userRecord.profileId,
    })
    .returning();

  return { templateId: template!.id, userEmail: setup.userEmail };
}

const [firstPhase, ...laterPhases] = simpleVoting.phases;

const mapTemplatePhases = (
  change: (phase: PhaseDefinition) => PhaseDefinition,
): DecisionSchemaDefinition['phases'] => [
  change(firstPhase),
  ...laterPhases.map(change),
];

const PHASE_RUBRIC = {
  type: 'object',
  'x-field-order': ['viability'],
  properties: {
    viability: { type: 'integer', title: 'Viability', maximum: 3 },
  },
} satisfies FormJsonSchema;

const TEMPLATE_RUBRIC = {
  type: 'object',
  'x-field-order': ['impact'],
  properties: { impact: { type: 'integer', title: 'Impact', maximum: 5 } },
} satisfies FormJsonSchema;

describe.concurrent('createInstanceFromTemplate', () => {
  it('should create an instance from a template with default phases', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    // Create the template and get authenticated user
    const { templateId, userEmail } = await createSimpleTemplate(
      testData,
      task.id,
    );
    const caller = await createAuthenticatedCaller(userEmail);

    const decisionName = `Test Decision ${task.id}`;
    const result = await caller.decision.createInstanceFromTemplate({
      templateId,
      name: decisionName,
    });

    // result.id is now the profile ID
    testData.trackProfileForCleanup(result.id);

    expect(result).toBeDefined();
    expect(result.id).toBeDefined();
    expect(result.name).toBe(decisionName);
    expect(result.processInstance.status).toBe('draft');

    // Verify instance data has phases
    const instance = await db.query.processInstances.findFirst({
      where: { id: result.processInstance.id },
    });

    expect(instance).toBeDefined();
    const instanceData = instance!.instanceData as DecisionInstanceData;
    expect(instanceData.phases).toBeDefined();
    expect(instanceData.phases.length).toBeGreaterThan(0);
    expect(instance!.currentStateId).toBe('submission');
  });

  it('drops the cached access of the creator so their admin role applies at once', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const { templateId, userEmail } = await createSimpleTemplate(
      testData,
      task.id,
    );
    const { session } = await createIsolatedSession(userEmail);
    const caller = createCaller(await createTestContextWithSession(session));
    // A `user` entry cached before the membership exists.
    await readCachedUser({ authUserId: session.user.id, fresh: 'stale' });

    const result = await caller.decision.createInstanceFromTemplate({
      templateId,
      name: `Cache Decision ${task.id}`,
    });
    testData.trackProfileForCleanup(result.id);

    expect(
      await readCachedUser({ authUserId: session.user.id, fresh: 'fresh' }),
    ).toBe('fresh');
  });

  it('mints a phase row and profile per template phase, in order', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const firstName = `Ideas Wanted ${task.id}`;
    const { templateId, userEmail } = await createSimpleTemplate(
      testData,
      task.id,
      { phases: [{ ...firstPhase, name: firstName }, ...laterPhases] },
    );
    const caller = await createAuthenticatedCaller(userEmail);

    const result = await caller.decision.createInstanceFromTemplate({
      templateId,
      name: `Phase Rows ${task.id}`,
    });
    testData.trackProfileForCleanup(result.id);

    const [{ instanceData }, rows] = await Promise.all([
      loadInstanceData(result.processInstance.id),
      loadPhaseRows(result.processInstance.id),
    ]);

    expect(instanceData.phases).toHaveLength(simpleVoting.phases.length);
    expectRowsMatchPhases(rows, instanceData.phases);
    expect(rows.map((row) => row.data)).toEqual(
      instanceData.phases.map(({ name: _name, ...data }) => data),
    );
    expect(rows[0]?.name).toBe(firstName);
  });

  it('stores none of the loaded form keys of a loaded phase passed to instance creation, and gives its rubric a new review form', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const reviewsData = new TestReviewsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ instanceCount: 1 });
    const sourceId = setup.instance.instance.id;
    const rubric: FormJsonSchema = {
      type: 'object',
      properties: { impact: { type: 'integer', title: 'Impact' } },
    };
    await reviewsData.setPhaseRubricForm(sourceId, 'initial', rubric);
    const loaded = (await loadInstancePhases(sourceId)).map((phase) => ({
      ...phase,
      reviewFormSchema: rubric,
    }));
    expect(loaded[0]?.formSchemas).toHaveLength(1);

    const profile = await createDecisionInstance({
      ...(await resolveInstanceCreator(setup.user)),
      processId: null,
      name: `Loaded Phases ${task.id}`,
      // @ts-expect-error A loaded phase is not stored phase data.
      instanceData: { phases: loaded },
    });
    testData.trackProfileForCleanup(profile.id);
    const instanceId = profile.processInstance?.id;
    if (!instanceId) {
      throw new Error('No instance was created');
    }

    const [{ instanceData }, rows] = await Promise.all([
      loadInstanceData(instanceId),
      loadPhaseRows(instanceId),
    ]);
    const stored = [...instanceData.phases, ...rows.map(({ data }) => data)];
    expect(stored).toHaveLength(loaded.length * 2);
    for (const phase of stored) {
      expect(phase).not.toHaveProperty('formSchemas');
      expect(phase).not.toHaveProperty('reviewFormSchema');
    }

    const sourceRubricId = loaded[0]?.formSchemas?.[0]?.formSchemaId;
    const reviewLinks = rows.map(({ formSchemas }) => formSchemas);
    expect(reviewLinks).toEqual(
      rows.map(() => [
        { type: 'review', formSchemaId: expect.any(String), schema: rubric },
      ]),
    );
    expect(
      reviewLinks.flat().map(({ formSchemaId }) => formSchemaId),
    ).not.toContain(sourceRubricId);
  });

  it("gives a phase's own template rubric a review form, and a phase without one none", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { templateId, userEmail } = await createSimpleTemplate(
      testData,
      task.id,
      {
        phases: mapTemplatePhases((phase) =>
          phase.id === 'review'
            ? { ...phase, rubricTemplate: PHASE_RUBRIC }
            : phase,
        ),
      },
    );
    const caller = await createAuthenticatedCaller(userEmail);

    const result = await caller.decision.createInstanceFromTemplate({
      templateId,
      name: `Phase Rubric ${task.id}`,
    });
    testData.trackProfileForCleanup(result.id);
    const processInstanceId = result.processInstance.id;

    const rows = await loadPhaseRows(processInstanceId);
    expect(
      rows.map((row) => ({
        phaseId: row.data.phaseId,
        reviewLinks: row.formSchemas.filter(({ type }) => type === 'review')
          .length,
        rubric: row.formSchemas.find(({ type }) => type === 'review')?.schema,
      })),
    ).toEqual([
      { phaseId: 'submission', reviewLinks: 0, rubric: undefined },
      { phaseId: 'review', reviewLinks: 1, rubric: PHASE_RUBRIC },
      { phaseId: 'voting', reviewLinks: 0, rubric: undefined },
      { phaseId: 'results', reviewLinks: 0, rubric: undefined },
    ]);
    const stored = await db.query.processPhases.findMany({
      where: { processInstanceId },
      columns: { data: true },
    });
    for (const { data } of stored) {
      expect(data).not.toHaveProperty('rubricTemplate');
      expect(data).not.toHaveProperty('reviewFormSchema');
    }
    const forms = await caller.decision.getPhaseFormSchemas({
      processInstanceId,
      phaseId: 'review',
      type: 'review',
    });
    expect(forms.formSchemas).toEqual([
      expect.objectContaining({ type: 'review', schema: PHASE_RUBRIC }),
    ]);
  });

  it('gives each review phase its own review form with the template-level rubric, and other phases none', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { templateId, userEmail } = await createSimpleTemplate(
      testData,
      task.id,
      {
        rubricTemplate: TEMPLATE_RUBRIC,
        phases: mapTemplatePhases((phase) =>
          phase.id === 'review' || phase.id === 'voting'
            ? { ...phase, rules: { ...phase.rules, reviews: { submit: true } } }
            : phase,
        ),
      },
    );
    const caller = await createAuthenticatedCaller(userEmail);

    const result = await caller.decision.createInstanceFromTemplate({
      templateId,
      name: `Template Rubric ${task.id}`,
    });
    testData.trackProfileForCleanup(result.id);
    const processInstanceId = result.processInstance.id;

    const rows = await loadPhaseRows(processInstanceId);
    const reviewLinkIds = rows.map((row) =>
      row.formSchemas
        .filter(({ type }) => type === 'review')
        .map(({ formSchemaId }) => formSchemaId),
    );
    expect(reviewLinkIds.map((ids) => ids.length)).toEqual([0, 1, 1, 0]);
    expect(reviewLinkIds[1]?.[0]).not.toBe(reviewLinkIds[2]?.[0]);
    expect(
      rows.map(
        (row) => row.formSchemas.find(({ type }) => type === 'review')?.schema,
      ),
    ).toEqual([undefined, TEMPLATE_RUBRIC, TEMPLATE_RUBRIC, undefined]);
    expect(
      await caller.decision.getPhaseFormSchemas({
        processInstanceId,
        phaseId: 'review',
        type: 'review',
      }),
    ).toEqual({
      formSchemas: [
        expect.objectContaining({ type: 'review', schema: TEMPLATE_RUBRIC }),
      ],
    });
    expect(
      await caller.decision.getPhaseFormSchemas({
        processInstanceId,
        phaseId: 'submission',
        type: 'review',
      }),
    ).toEqual({ formSchemas: [] });
  });

  it.for([
    {
      label: 'names a nameless phase after its id',
      name: '  ',
      expected: firstPhase.id,
    },
    {
      label: 'accepts a phase name of exactly the maximum length',
      name: 'x'.repeat(MAX_PHASE_NAME_LENGTH),
      expected: 'x'.repeat(MAX_PHASE_NAME_LENGTH),
    },
  ])('$label', async ({ name, expected }, { task, onTestFinished }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { templateId, userEmail } = await createSimpleTemplate(
      testData,
      task.id,
      { phases: [{ ...firstPhase, name }, ...laterPhases] },
    );
    const caller = await createAuthenticatedCaller(userEmail);

    const result = await caller.decision.createInstanceFromTemplate({
      templateId,
      name: `Phase Name ${task.id}`,
    });
    testData.trackProfileForCleanup(result.id);

    const [row] = await loadPhaseRows(result.processInstance.id);
    expect(row?.name).toBe(expected);
  });

  it('refuses a template whose phases cannot be minted before writing anything', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { templateId, userEmail } = await createSimpleTemplate(
      testData,
      task.id,
      { phases: [{ ...firstPhase, id: '' }, ...laterPhases] },
    );
    const caller = await createAuthenticatedCaller(userEmail);

    const name = `Bad Phase Ids ${task.id}`;
    await expect(
      caller.decision.createInstanceFromTemplate({ templateId, name }),
    ).rejects.toMatchObject({
      cause: {
        name: 'ValidationError',
        message: expect.stringMatching(/There is a phase with no id/),
      },
    });

    await expectNothingNamed(name);
  });

  it('should NOT create transitions for DRAFT instances (transitions are created on publish)', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    // Create the template and get authenticated user
    const { templateId, userEmail } = await createSimpleTemplate(
      testData,
      task.id,
    );
    const caller = await createAuthenticatedCaller(userEmail);

    const result = await caller.decision.createInstanceFromTemplate({
      templateId,
      name: `Transition Test ${task.id}`,
    });

    // result.id is now the profile ID
    testData.trackProfileForCleanup(result.id);

    expect(result.processInstance.id).toBeDefined();
    expect(result.processInstance.status).toBe('draft');

    // Verify NO transitions were created for DRAFT instance
    // Transitions are only created when the instance is published
    const transitions = await db.query.decisionProcessTransitions.findMany({
      where: { processInstanceId: result.processInstance.id },
    });

    expect(transitions.length).toBe(0);
  });

  it('should require authentication', async ({ task }) => {
    // Create an unauthenticated caller
    const caller = createCaller({
      session: null,
      user: null,
    } as never);

    await expect(
      caller.decision.createInstanceFromTemplate({
        templateId: 'simple',
        name: `Auth Test ${task.id}`,
      }),
    ).rejects.toThrow();
  });

  it('should return 404 for non-existent template', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    // Create setup to get an authenticated user (but don't create template)
    const setup = await testData.createDecisionSetup({ instanceCount: 0 });
    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.createInstanceFromTemplate({
        templateId: '00000000-0000-0000-0000-000000000000', // Valid UUID that doesn't exist
        name: `Not Found Test ${task.id}`,
      }),
    ).rejects.toThrow(/not found/i);
  });

  it('should validate name minimum length', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    // Create the template and get authenticated user
    const { templateId, userEmail } = await createSimpleTemplate(
      testData,
      task.id,
    );
    const caller = await createAuthenticatedCaller(userEmail);

    await expect(
      caller.decision.createInstanceFromTemplate({
        templateId,
        name: 'AB', // Less than 3 characters
      }),
    ).rejects.toThrow();
  });

  it('should create a profile for the decision instance', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    // Create the template and get authenticated user
    const { templateId, userEmail } = await createSimpleTemplate(
      testData,
      task.id,
    );
    const caller = await createAuthenticatedCaller(userEmail);

    const decisionName = `Profile Test ${task.id}`;
    const result = await caller.decision.createInstanceFromTemplate({
      templateId,
      name: decisionName,
    });

    // result.id is now the profile ID
    testData.trackProfileForCleanup(result.id);

    // Profile data is now directly in the result
    expect(result.id).toBeDefined();
    expect(result.name).toBe(decisionName);
    expect(result.type).toBe('decision');
    expect(result.processInstance).toBeDefined();
    expect(result.processInstance.id).toBeDefined();
  });

  it('should copy proposalTemplate from template into instance data', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const formSchema = {
      type: 'object' as const,
      properties: {
        title: { type: 'string' as const, title: 'Title' },
        description: { type: 'string' as const, title: 'Description' },
      },
      required: ['title'],
    };

    const { templateId, userEmail } = await createSimpleTemplate(
      testData,
      task.id,
      { proposalTemplate: formSchema },
    );
    const caller = await createAuthenticatedCaller(userEmail);

    const result = await caller.decision.createInstanceFromTemplate({
      templateId,
      name: `Proposal Template Decision ${task.id}`,
    });

    testData.trackProfileForCleanup(result.id);

    const instance = await db.query.processInstances.findFirst({
      where: { id: result.processInstance.id },
    });

    const instanceData = instance!.instanceData as DecisionInstanceData;
    expect(instanceData.proposalTemplate).toEqual(formSchema);
  });

  it('should set ownerProfileId to individual profile and stewardProfileId to currentProfileId', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ instanceCount: 0 });

    const [userRecord] = await db
      .select()
      .from(users)
      .where(eq(users.email, setup.userEmail));

    expect(userRecord!.profileId).toBeDefined();
    expect(userRecord!.currentProfileId).toBe(setup.organization.profileId);

    const [template] = await db
      .insert(decisionProcesses)
      .values({
        name: `Owner/Steward Template ${task.id}`,
        processSchema: simpleVoting,
        createdByProfileId: userRecord!.profileId!,
      })
      .returning();

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.createInstanceFromTemplate({
      templateId: template!.id,
      name: `Owner Steward Test ${task.id}`,
    });

    testData.trackProfileForCleanup(result.id);

    const instance = await db.query.processInstances.findFirst({
      where: { id: result.processInstance.id },
    });

    expect(instance!.ownerProfileId).toBe(userRecord!.profileId);
    expect(instance!.stewardProfileId).toBe(setup.organization.profileId);
  });

  it('should fall back stewardProfileId to individual profile when currentProfileId is null', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ instanceCount: 0 });

    const [userRecord] = await db
      .select()
      .from(users)
      .where(eq(users.email, setup.userEmail));

    await db
      .update(users)
      .set({ currentProfileId: null })
      .where(eq(users.id, userRecord!.id));

    const [template] = await db
      .insert(decisionProcesses)
      .values({
        name: `No Org Context Template ${task.id}`,
        processSchema: simpleVoting,
        createdByProfileId: userRecord!.profileId!,
      })
      .returning();

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.createInstanceFromTemplate({
      templateId: template!.id,
      name: `No Org Context Test ${task.id}`,
    });

    testData.trackProfileForCleanup(result.id);

    const instance = await db.query.processInstances.findFirst({
      where: { id: result.processInstance.id },
    });

    expect(instance!.ownerProfileId).toBe(userRecord!.profileId);
    expect(instance!.stewardProfileId).toBe(userRecord!.profileId);
  });
});

describeDecisionAccessTierGating('createInstanceFromTemplate', {
  noJwtNonPublic: accessTierGatingCell(
    'rejects no-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      await testData.createDecisionSetup({ instanceCount: 0 });

      const caller = await callers.noJwt();

      await expectFailsAccessTierGate(
        caller.decision.createInstanceFromTemplate({
          templateId: '00000000-0000-0000-0000-000000000000',
          name: `no-JWT ${task.id}`,
        }),
        'none',
      );
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'rejects anon-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      await testData.createDecisionSetup({ instanceCount: 0 });

      const caller = await callers.anonJwt();

      await expectFailsAccessTierGate(
        caller.decision.createInstanceFromTemplate({
          templateId: '00000000-0000-0000-0000-000000000000',
          name: `anon ${task.id}`,
        }),
        'anon',
      );
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'admits user-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      await testData.createDecisionSetup({ instanceCount: 0 });

      const caller = await callers.userJwt();

      await expectPassesAccessTierGate(
        caller.decision.createInstanceFromTemplate({
          templateId: '00000000-0000-0000-0000-000000000000',
          name: `anon ${task.id}`,
        }),
      );
    },
  ),

  networkJwtNonPublic: accessTierGatingCell(
    'admits network-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { templateId, userEmail } = await createSimpleTemplate(
        testData,
        task.id,
      );

      const caller = await callers.networkJwt(userEmail);

      const result = await caller.decision.createInstanceFromTemplate({
        templateId,
        name: `Common-JWT ${task.id}`,
      });
      expect(result.id).toBeDefined();
      testData.trackProfileForCleanup(result.id);
    },
  ),
});
