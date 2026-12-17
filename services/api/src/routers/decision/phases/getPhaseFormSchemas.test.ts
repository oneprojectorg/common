import type { FormJsonSchema } from '@op/common';
import {
  PROPOSAL_FIELD_DESCRIPTION_MAX_LENGTH,
  RUBRIC_CRITERION_DESCRIPTION_MAX_LENGTH,
} from '@op/common/client';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { ProcessPhaseFormSchemaType, processInstances } from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import {
  entrySchema,
  insertFormSchema,
  insertPhaseFormLink,
  instanceFormSchema,
  loadPhaseFormLinks,
  setCurrentBlobPhaseFormSchema,
  setCurrentPhaseFormSchema,
  setStaleInstanceRubric,
  setStalePhaseFormKey,
  setStalePhaseProposalTemplate,
  setStalePhaseRubric,
} from '../../../test/helpers/formSchemaTestUtils';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectPassesAccessTierGate,
} from '../../../test/helpers/gating/decision';
import { loadPhaseRows } from '../../../test/helpers/phaseTestUtils';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

const REVIEW_FORM_SCHEMA = {
  type: 'object' as const,
  properties: {
    score: { type: 'integer' as const, minimum: 1, maximum: 5 },
  },
};

const PROCESS_RUBRIC_TEMPLATE = {
  type: 'object' as const,
  properties: {
    clarity: { type: 'integer' as const, minimum: 1, maximum: 3 },
  },
};

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

async function setupRubricDecision(
  task: { id: string },
  onTestFinished: (fn: () => void | Promise<void>) => void,
) {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    proposalTemplate: instanceFormSchema,
  });
  const processInstanceId = setup.instance.instance.id;
  const [initial] = await loadPhaseRows(processInstanceId);
  if (!initial) {
    throw new Error('Expected the template phase rows');
  }
  const caller = await createAuthenticatedCaller(setup.userEmail);
  return { caller, processInstanceId, initial };
}

/** Leaves the instance without its own template, as an instance made before templates were copied. */
async function removeInstanceTemplate(instanceId: string) {
  const instance = await db.query.processInstances.findFirst({
    where: { id: instanceId },
    columns: { instanceData: true },
  });
  if (!instance?.instanceData) {
    throw new Error(`Instance ${instanceId} has no instance data`);
  }
  await db
    .update(processInstances)
    .set({
      instanceData: { ...instance.instanceData, proposalTemplate: undefined },
    })
    .where(eq(processInstances.id, instanceId));
}

describe.concurrent('getPhaseFormSchemas', () => {
  it('returns the form schema row of a phase that names one, and the instance template for another phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate: instanceFormSchema,
    });
    const processInstanceId = setup.instance.instance.id;
    const row = await insertFormSchema({
      processInstanceId,
      name: 'Phase form',
      schema: entrySchema,
    });
    await setCurrentPhaseFormSchema(processInstanceId, row.id);

    const caller = await createAuthenticatedCaller(setup.userEmail);

    expect(
      await caller.decision.getPhaseFormSchemas({
        processInstanceId,
        phaseId: 'initial',
        type: 'proposal',
      }),
    ).toEqual({
      formSchemas: [
        {
          id: row.id,
          name: 'Phase form',
          type: 'proposal',
          schema: entrySchema,
        },
      ],
    });
    expect(
      await caller.decision.getPhaseFormSchemas({
        processInstanceId,
        phaseId: 'final',
        type: 'proposal',
      }),
    ).toEqual({
      formSchemas: [
        { id: null, name: null, type: 'proposal', schema: instanceFormSchema },
      ],
    });
  });

  it('returns stored forms whose field descriptions are past the input caps', async ({
    task,
    onTestFinished,
  }) => {
    const { caller, processInstanceId } = await setupRubricDecision(
      task,
      onTestFinished,
    );
    const withLongDescription = (
      schema: FormJsonSchema,
      length: number,
    ): FormJsonSchema => ({
      ...schema,
      properties: Object.fromEntries(
        Object.entries(schema.properties ?? {}).map(([key, field]) => [
          key,
          { ...field, description: 'a'.repeat(length) },
        ]),
      ),
    });
    const proposalForm = withLongDescription(
      entrySchema,
      PROPOSAL_FIELD_DESCRIPTION_MAX_LENGTH + 1,
    );
    const rubric = withLongDescription(
      REVIEW_FORM_SCHEMA,
      RUBRIC_CRITERION_DESCRIPTION_MAX_LENGTH + 1,
    );
    for (const [name, schema, type] of [
      ['Long proposal form', proposalForm, ProcessPhaseFormSchemaType.PROPOSAL],
      ['Long rubric', rubric, ProcessPhaseFormSchemaType.REVIEW],
    ] as const) {
      const row = await insertFormSchema({ processInstanceId, name, schema });
      await insertPhaseFormLink({
        instanceId: processInstanceId,
        phaseId: 'initial',
        formSchemaId: row.id,
        type,
      });
    }

    const { formSchemas } = await caller.decision.getPhaseFormSchemas({
      processInstanceId,
      phaseId: 'initial',
    });

    expect(formSchemas.map(({ schema }) => schema)).toEqual([
      proposalForm,
      rubric,
    ]);
  });

  it('returns the form of a phase that has a link and no pointer', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate: instanceFormSchema,
    });
    const processInstanceId = setup.instance.instance.id;
    const row = await insertFormSchema({
      processInstanceId,
      name: 'Phase form',
      schema: entrySchema,
    });
    await insertPhaseFormLink({
      instanceId: processInstanceId,
      phaseId: 'initial',
      formSchemaId: row.id,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    expect(
      await caller.decision.getPhaseFormSchemas({
        processInstanceId,
        phaseId: 'initial',
        type: 'proposal',
      }),
    ).toEqual({
      formSchemas: [
        {
          id: row.id,
          name: 'Phase form',
          type: 'proposal',
          schema: entrySchema,
        },
      ],
    });
  });

  it('ignores a leftover pointer on a phase row with no link', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate: instanceFormSchema,
    });
    const processInstanceId = setup.instance.instance.id;
    const row = await insertFormSchema({
      processInstanceId,
      name: 'Pointed form',
      schema: entrySchema,
    });
    await setStalePhaseFormKey({
      instanceId: processInstanceId,
      phaseId: 'initial',
      formSchemaId: row.id,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    expect(
      await caller.decision.getPhaseFormSchemas({
        processInstanceId,
        phaseId: 'initial',
        type: 'proposal',
      }),
    ).toEqual({
      formSchemas: [
        { id: null, name: null, type: 'proposal', schema: instanceFormSchema },
      ],
    });
  });

  it('returns the instance template, not a proposal form stored in the data of a phase row with no link', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate: instanceFormSchema,
    });
    const processInstanceId = setup.instance.instance.id;
    await setStalePhaseProposalTemplate({
      instanceId: processInstanceId,
      phaseId: 'initial',
      proposalTemplate: entrySchema,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    expect(
      await caller.decision.getPhaseFormSchemas({
        processInstanceId,
        phaseId: 'initial',
        type: 'proposal',
      }),
    ).toEqual({
      formSchemas: [
        { id: null, name: null, type: 'proposal', schema: instanceFormSchema },
      ],
    });
  });

  it('returns the linked form when the pointer of the phase names another form', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate: instanceFormSchema,
    });
    const processInstanceId = setup.instance.instance.id;
    const [linked, pointed] = await Promise.all(
      ['Linked form', 'Pointed form'].map((name) =>
        insertFormSchema({ processInstanceId, name, schema: entrySchema }),
      ),
    );
    if (!linked || !pointed) {
      throw new Error('Expected two form rows');
    }
    await insertPhaseFormLink({
      instanceId: processInstanceId,
      phaseId: 'initial',
      formSchemaId: linked.id,
    });
    await setStalePhaseFormKey({
      instanceId: processInstanceId,
      phaseId: 'initial',
      formSchemaId: pointed.id,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getPhaseFormSchemas({
      processInstanceId,
      phaseId: 'initial',
      type: 'proposal',
    });

    expect(result.formSchemas.map(({ id }) => id)).toEqual([linked.id]);
  });

  it('refuses with a conflict when the phase links two proposal forms', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate: instanceFormSchema,
    });
    const processInstanceId = setup.instance.instance.id;
    const forms = await Promise.all(
      ['First form', 'Second form'].map((name) =>
        insertFormSchema({ processInstanceId, name, schema: entrySchema }),
      ),
    );
    for (const { id } of forms) {
      await insertPhaseFormLink({
        instanceId: processInstanceId,
        phaseId: 'initial',
        formSchemaId: id,
      });
    }

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.getPhaseFormSchemas({
        processInstanceId,
        phaseId: 'initial',
        type: 'proposal',
      }),
    ).rejects.toMatchObject({ cause: { name: 'ConflictError' } });
  });

  it('refuses with a conflict when the phase links two rubrics', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate: instanceFormSchema,
    });
    const processInstanceId = setup.instance.instance.id;
    const rubrics = await Promise.all(
      ['First rubric', 'Second rubric'].map((name) =>
        insertFormSchema({
          processInstanceId,
          name,
          schema: REVIEW_FORM_SCHEMA,
        }),
      ),
    );
    for (const { id } of rubrics) {
      await insertPhaseFormLink({
        instanceId: processInstanceId,
        phaseId: 'initial',
        formSchemaId: id,
        type: ProcessPhaseFormSchemaType.REVIEW,
      });
    }

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.getPhaseFormSchemas({
        processInstanceId,
        phaseId: 'initial',
        type: 'review',
      }),
    ).rejects.toMatchObject({ cause: { name: 'ConflictError' } });
  });

  it('returns the form a blob phase points at in a decision with no phase rows', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate: instanceFormSchema,
    });
    const processInstanceId = setup.instance.instance.id;
    const row = await insertFormSchema({
      processInstanceId,
      name: 'Blob form',
      schema: entrySchema,
    });
    await testData.removePhaseRows(processInstanceId);
    await setCurrentBlobPhaseFormSchema(processInstanceId, row.id);

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getPhaseFormSchemas({
      processInstanceId,
      phaseId: 'initial',
      type: 'proposal',
    });

    expect(result.formSchemas.map(({ id }) => id)).toEqual([row.id]);
  });

  it('returns the instance template without a row id when the phase names no form schema row', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate: instanceFormSchema,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getPhaseFormSchemas({
      processInstanceId: setup.instance.instance.id,
      phaseId: 'initial',
      type: 'proposal',
    });

    expect(result).toEqual({
      formSchemas: [
        { id: null, name: null, type: 'proposal', schema: instanceFormSchema },
      ],
    });
  });

  it('returns the process template without a row id when the instance has none of its own', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate: instanceFormSchema,
    });
    const processInstanceId = setup.instance.instance.id;
    await removeInstanceTemplate(processInstanceId);

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getPhaseFormSchemas({
      processInstanceId,
      phaseId: 'initial',
      type: 'proposal',
    });

    expect(result).toEqual({
      formSchemas: [
        { id: null, name: null, type: 'proposal', schema: instanceFormSchema },
      ],
    });
  });

  it('throws NOT_FOUND when a blob phase names a form schema row that does not exist', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate: instanceFormSchema,
    });
    const processInstanceId = setup.instance.instance.id;
    // A link cannot name a missing row, so only a blob phase can.
    await testData.removePhaseRows(processInstanceId);
    await setCurrentBlobPhaseFormSchema(processInstanceId, randomUUID());

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.getPhaseFormSchemas({
        processInstanceId,
        phaseId: 'initial',
        type: 'proposal',
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 404 } });
  });

  it('throws NOT_FOUND for a phase the instance does not have', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate: instanceFormSchema,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.getPhaseFormSchemas({
        processInstanceId: setup.instance.instance.id,
        phaseId: 'unknown-phase',
        type: 'proposal',
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 404 } });
  });

  it("returns the phase's rubric form row with its id for type review, over the process-wide rubric", async ({
    task,
    onTestFinished,
  }) => {
    const { caller, processInstanceId, initial } = await setupRubricDecision(
      task,
      onTestFinished,
    );
    await setStaleInstanceRubric({
      instanceId: processInstanceId,
      rubricTemplate: PROCESS_RUBRIC_TEMPLATE,
    });
    await caller.decision.updatePhase({
      phaseId: initial.id,
      data: { formSchemas: [{ type: 'review', schema: REVIEW_FORM_SCHEMA }] },
    });
    const [link] = await loadPhaseFormLinks(initial.id);

    expect(
      await caller.decision.getPhaseFormSchemas({
        processInstanceId,
        phaseId: 'initial',
        type: 'review',
      }),
    ).toEqual({
      formSchemas: [
        {
          id: link?.formSchemaId,
          name: 'Rubric',
          type: 'review',
          schema: REVIEW_FORM_SCHEMA,
        },
      ],
    });
  });

  it('returns no rubric for a phase whose rubric is stored only in its data or the instance data', async ({
    task,
    onTestFinished,
  }) => {
    const { caller, processInstanceId } = await setupRubricDecision(
      task,
      onTestFinished,
    );
    await setStaleInstanceRubric({
      instanceId: processInstanceId,
      rubricTemplate: PROCESS_RUBRIC_TEMPLATE,
    });
    await setStalePhaseRubric({
      instanceId: processInstanceId,
      phaseId: 'initial',
      rubricTemplate: REVIEW_FORM_SCHEMA,
    });

    expect(
      await caller.decision.getPhaseFormSchemas({
        processInstanceId,
        phaseId: 'initial',
        type: 'review',
      }),
    ).toEqual({ formSchemas: [] });
  });

  it('returns the proposal form and then the rubric of the phase when no type is given', async ({
    task,
    onTestFinished,
  }) => {
    const { caller, processInstanceId, initial } = await setupRubricDecision(
      task,
      onTestFinished,
    );
    const form = await insertFormSchema({
      processInstanceId,
      name: 'Phase form',
      schema: entrySchema,
    });
    await setCurrentPhaseFormSchema(processInstanceId, form.id);
    await caller.decision.updatePhase({
      phaseId: initial.id,
      data: { formSchemas: [{ type: 'review', schema: REVIEW_FORM_SCHEMA }] },
    });
    const rubricLink = (await loadPhaseFormLinks(initial.id)).find(
      ({ type }) => type === 'review',
    );

    expect(
      await caller.decision.getPhaseFormSchemas({
        processInstanceId,
        phaseId: 'initial',
      }),
    ).toEqual({
      formSchemas: [
        {
          id: form.id,
          name: 'Phase form',
          type: 'proposal',
          schema: entrySchema,
        },
        {
          id: rubricLink?.formSchemaId,
          name: 'Rubric',
          type: 'review',
          schema: REVIEW_FORM_SCHEMA,
        },
      ],
    });
  });

  it('returns no rubric form when neither the phase nor the process has a rubric', async ({
    task,
    onTestFinished,
  }) => {
    const { caller, processInstanceId } = await setupRubricDecision(
      task,
      onTestFinished,
    );

    expect(
      await caller.decision.getPhaseFormSchemas({
        processInstanceId,
        phaseId: 'initial',
        type: 'review',
      }),
    ).toEqual({ formSchemas: [] });
  });

  it('returns FORBIDDEN for a user with no access to the instance', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: false,
      proposalTemplate: instanceFormSchema,
    });
    // Another organization, so the organization fallback grants no read.
    const separateOrgSetup = await testData.createDecisionSetup({
      instanceCount: 0,
    });
    const outsider = await testData.createMemberUser({
      organization: separateOrgSetup.organization,
      instanceProfileIds: [],
    });

    const outsiderCaller = await createAuthenticatedCaller(outsider.email);

    await expect(
      outsiderCaller.decision.getPhaseFormSchemas({
        processInstanceId: setup.instance.instance.id,
        phaseId: 'initial',
        type: 'proposal',
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });
  });
});

describeDecisionAccessTierGating('getPhaseFormSchemas', {
  noJwtNonPublic: accessTierGatingCell(
    'admits no-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const caller = await callers.noJwt();

      await expectPassesAccessTierGate(
        caller.decision.getPhaseFormSchemas({
          processInstanceId: setup.instance.instance.id,
          phaseId: 'initial',
          type: 'proposal',
        }),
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
      const caller = await callers.anonJwt();

      await expectPassesAccessTierGate(
        caller.decision.getPhaseFormSchemas({
          processInstanceId: setup.instance.instance.id,
          phaseId: 'initial',
          type: 'proposal',
        }),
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
      const caller = await callers.userJwt();

      await expectPassesAccessTierGate(
        caller.decision.getPhaseFormSchemas({
          processInstanceId: setup.instance.instance.id,
          phaseId: 'initial',
          type: 'proposal',
        }),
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
      const caller = await callers.networkJwt(setup.userEmail);

      await expectPassesAccessTierGate(
        caller.decision.getPhaseFormSchemas({
          processInstanceId: setup.instance.instance.id,
          phaseId: 'initial',
          type: 'proposal',
        }),
      );
    },
  ),
});
