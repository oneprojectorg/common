import { TestDecisionsDataManager } from '@op/common/testing';
import { db, eq, sql } from '@op/db/client';
import {
  EntityType,
  ProcessPhaseFormSchemaType,
  processPhaseFormSchemas,
  processPhases,
  profiles,
} from '@op/db/schema';
import { logger } from '@op/logging';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  insertPhase,
  listPhases,
  listPhasesByInstance,
  reconcilePhases,
} from './phaseHelpers';
import { getBlobPhases } from './schemas/instanceData';
import type { FormJsonSchema } from './types';
import { getPhaseFormSchemaId } from './utils/getPhaseFormSchemaId';

const PHASE_FORM: FormJsonSchema = {
  type: 'object',
  properties: { title: { type: 'string' } },
};
const OTHER_FORM: FormJsonSchema = {
  type: 'object',
  properties: { impact: { type: 'string' } },
};
const MALFORMED_FORM = { type: 'object', properties: 'not an object' };

describe.concurrent('insertPhase slug', () => {
  it('draws a new slug when the first one is taken', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, testData, taken } = await setup(task, onTestFinished);
    const fresh = randomUUID().slice(0, 8);
    const slugs = [taken, fresh];

    const { profile } = await db.transaction((tx) =>
      insertPhase({
        tx,
        processInstanceId: instanceId,
        name: 'Review',
        sortOrder: 0,
        generateSlug: () => slugs.shift() ?? randomUUID().slice(0, 8),
      }),
    );
    testData.trackProfileForCleanup(profile.id);

    expect(profile.slug).toBe(fresh);
  });

  it('gives up after three taken slugs and writes nothing', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, taken } = await setup(task, onTestFinished);
    let attempts = 0;

    const name = `Unlucky ${randomUUID()}`;
    await expect(
      db.transaction((tx) =>
        insertPhase({
          tx,
          processInstanceId: instanceId,
          name,
          sortOrder: 0,
          generateSlug: () => {
            attempts++;
            return taken;
          },
        }),
      ),
    ).rejects.toMatchObject({
      name: 'CommonError',
      message: 'Failed to create phase profile',
    });

    expect(attempts).toBe(3);
    const leftover = await db.query.profiles.findMany({
      where: { name },
      columns: { id: true },
    });
    expect(leftover).toHaveLength(0);
  });
});

describe.concurrent('insertPhase data', () => {
  it('stores settings without a settings schema', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, testData } = await setup(task, onTestFinished);

    const { phase, profile } = await db.transaction((tx) =>
      insertPhase({
        tx,
        processInstanceId: instanceId,
        name: 'Voting',
        sortOrder: 0,
        data: { settings: { budget: 100 } },
      }),
    );
    testData.trackProfileForCleanup(profile.id);

    expect(phase.data).toEqual({ settings: { budget: 100 } });
  });
});

describe.concurrent('insertPhase form', () => {
  it('links the form of a new phase and stores no pointer in its data', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, instanceId, formSchemaId } = await setUpPhaseForm(
      task,
      onTestFinished,
    );

    const { phase, profile } = await db.transaction((tx) =>
      insertPhase({
        tx,
        processInstanceId: instanceId,
        name: 'Submit',
        sortOrder: 2,
        formSchemas: [{ type: 'proposal', formSchemaId, schema: PHASE_FORM }],
      }),
    );
    testData.trackProfileForCleanup(profile.id);

    expect(phase.data).toEqual({});
    expect(await loadLinks(phase.id)).toEqual([
      { formSchemaId, type: ProcessPhaseFormSchemaType.PROPOSAL },
    ]);
  });
});

describe.concurrent('listPhases form', () => {
  it('reads the form of a phase row from its proposal link', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, phaseRowId, formSchemaId } = await setUpPhaseForm(
      task,
      onTestFinished,
    );
    await insertLink({ phaseRowId, formSchemaId });

    const phase = await loadPhaseRow({ instanceId, phaseRowId });

    expect(phase.formSchemas).toEqual([
      { type: 'proposal', formSchemaId, schema: PHASE_FORM },
    ]);
  });

  it('ignores the stored pointer of a phase row with no link', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, phaseRowId, formSchemaId } = await setUpPhaseForm(
      task,
      onTestFinished,
    );
    await storePointer({ phaseRowId, formSchemaId });

    const phase = await loadPhaseRow({ instanceId, phaseRowId });

    expect(phase.formSchemas).toEqual([]);
    expect(phase.data).not.toHaveProperty('formSchemaId');
  });

  it('reads the linked form when the stored pointer names another form', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, instanceId, phaseRowId, formSchemaId } =
      await setUpPhaseForm(task, onTestFinished);
    const other = await testData.createFormSchema({
      processInstanceId: instanceId,
      name: 'Other form',
      schema: OTHER_FORM,
    });
    await insertLink({ phaseRowId, formSchemaId });
    await storePointer({ phaseRowId, formSchemaId: other.id });

    const phase = await loadPhaseRow({ instanceId, phaseRowId });

    expect(phase.formSchemas).toEqual([
      { type: 'proposal', formSchemaId, schema: PHASE_FORM },
    ]);
  });

  it('reads no form for a phase row with neither a link nor a pointer', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, phaseRowId } = await setUpPhaseForm(
      task,
      onTestFinished,
    );

    const phase = await loadPhaseRow({ instanceId, phaseRowId });

    expect(phase.formSchemas).toEqual([]);
  });

  it('loads both proposal links of a phase row, for the form helper to refuse', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, instanceId, phaseRowId, formSchemaId } =
      await setUpPhaseForm(task, onTestFinished);
    const other = await testData.createFormSchema({
      processInstanceId: instanceId,
      name: 'Other form',
      schema: OTHER_FORM,
    });
    await insertLink({ phaseRowId, formSchemaId });
    await insertLink({ phaseRowId, formSchemaId: other.id });

    const phase = await loadPhaseRow({ instanceId, phaseRowId });

    expect(phase.formSchemas).toEqual(
      expect.arrayContaining([
        { type: 'proposal', formSchemaId, schema: PHASE_FORM },
        { type: 'proposal', formSchemaId: other.id, schema: OTHER_FORM },
      ]),
    );
    expect(phase.formSchemas).toHaveLength(2);
  });

  it('loads a proposal link and a review link of a phase row, each with its form', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, instanceId, phaseRowId, formSchemaId } =
      await setUpPhaseForm(task, onTestFinished);
    const rubric = await testData.createFormSchema({
      processInstanceId: instanceId,
      name: 'Rubric',
      schema: OTHER_FORM,
    });
    await insertLink({ phaseRowId, formSchemaId });
    await insertLink({
      phaseRowId,
      formSchemaId: rubric.id,
      type: ProcessPhaseFormSchemaType.REVIEW,
    });

    const phase = await loadPhaseRow({ instanceId, phaseRowId });

    expect(phase.formSchemas).toEqual(
      expect.arrayContaining([
        { type: 'proposal', formSchemaId, schema: PHASE_FORM },
        { type: 'review', formSchemaId: rubric.id, schema: OTHER_FORM },
      ]),
    );
    expect(phase.formSchemas).toHaveLength(2);
    expect(phase.data).not.toHaveProperty('formSchemas');
  });

  it('leaves a linked proposal form that does not parse out of the list and logs it, keeping the review form', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, phaseRowId, proposalFormId, rubricId } =
      await setUpMalformedProposalForm(task, onTestFinished);

    const phase = await loadPhaseRow({ instanceId, phaseRowId });

    expect(phase.formSchemas).toEqual([
      { type: 'review', formSchemaId: rubricId, schema: OTHER_FORM },
    ]);
    expect(phase.unlistedProposalFormSchemaIds).toEqual([proposalFormId]);
    expect(logger.error).toHaveBeenCalledWith(
      'Linked proposal form does not parse',
      { processPhaseId: phaseRowId, formSchemaId: proposalFormId },
    );
  });

  it('reads a list with a linked proposal form that does not parse next to a healthy decision', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, proposalFormId } = await setUpMalformedProposalForm(
      task,
      onTestFinished,
    );
    const healthy = await setUpPhaseForm(task, onTestFinished);
    await insertLink({
      phaseRowId: healthy.phaseRowId,
      formSchemaId: healthy.formSchemaId,
    });

    const rowsById = await listPhasesByInstance({
      db,
      processInstanceIds: [instanceId, healthy.instanceId],
    });

    // Each setup links the forms to the first phase row of its decision.
    expect(
      rowsById.get(instanceId)?.[0]?.unlistedProposalFormSchemaIds,
    ).toEqual([proposalFormId]);
    expect(rowsById.get(healthy.instanceId)?.[0]?.formSchemas).toEqual([
      {
        type: 'proposal',
        formSchemaId: healthy.formSchemaId,
        schema: PHASE_FORM,
      },
    ]);
  });

  it('ignores form keys stored in the data of a linked phase row', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, instanceId, phaseRowId, formSchemaId } =
      await setUpPhaseForm(task, onTestFinished);
    const other = await testData.createFormSchema({
      processInstanceId: instanceId,
      name: 'Other form',
      schema: OTHER_FORM,
    });
    await insertLink({ phaseRowId, formSchemaId });
    await storeDataKeys({
      phaseRowId,
      keys: {
        unlistedProposalFormSchemaIds: [other.id],
        formSchemas: [{ type: 'proposal', formSchemaId: other.id }],
        reviewFormSchema: OTHER_FORM,
      },
    });

    const phase = await loadPhaseRow({ instanceId, phaseRowId });

    expect(getPhaseFormSchemaId({ phase, type: 'proposal' })).toBe(
      formSchemaId,
    );
    expect(phase).not.toHaveProperty('unlistedProposalFormSchemaIds');
    for (const key of [
      'unlistedProposalFormSchemaIds',
      'formSchemas',
      'reviewFormSchema',
    ]) {
      expect(phase.data).not.toHaveProperty(key);
    }
  });

  it('refuses to read a phase row whose linked review form does not parse', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, instanceId, phaseRowId } = await setUpPhaseForm(
      task,
      onTestFinished,
    );
    const rubric = await testData.createFormSchema({
      processInstanceId: instanceId,
      name: 'Malformed rubric',
      schema: MALFORMED_FORM,
    });
    await insertLink({
      phaseRowId,
      formSchemaId: rubric.id,
      type: ProcessPhaseFormSchemaType.REVIEW,
    });

    await expect(
      listPhases({ db, processInstanceId: instanceId }),
    ).rejects.toMatchObject({ name: 'ValidationError' });
  });
});

describe.concurrent('reconcilePhases form', () => {
  it('drops the stored pointer of a phase row with no link when its data changes', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, phaseRowId, formSchemaId } = await setUpPhaseForm(
      task,
      onTestFinished,
    );
    await storePointer({ phaseRowId, formSchemaId });

    await updateFirstPhaseDescription(instanceId);

    const data = await loadStoredData(phaseRowId);
    expect(data).toMatchObject({ description: 'Changed' });
    expect(data).not.toHaveProperty('formSchemaId');
    expect(await loadLinks(phaseRowId)).toEqual([]);
  });

  it('stores no pointer for a linked phase row when its data changes', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, phaseRowId, formSchemaId } = await setUpPhaseForm(
      task,
      onTestFinished,
    );
    await insertLink({ phaseRowId, formSchemaId });

    await updateFirstPhaseDescription(instanceId);

    const data = await loadStoredData(phaseRowId);
    expect(data).toMatchObject({ description: 'Changed' });
    expect(data).not.toHaveProperty('formSchemaId');
  });

  it('writes no stale form key of a blob phase into the new row and links its pointer', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, instanceId, formSchemaId } = await setUpPhaseForm(
      task,
      onTestFinished,
    );
    await testData.removePhaseRows(instanceId);

    const [row] = await db.transaction((tx) =>
      reconcilePhases({
        tx,
        processInstanceId: instanceId,
        existing: [],
        phases: [
          {
            phaseId: 'initial',
            name: 'Initial',
            description: 'Kept',
            reviewFormSchema: OTHER_FORM,
            formSchemas: [],
            unlistedProposalFormSchemaIds: [formSchemaId],
          },
        ],
      }),
    );
    if (!row) {
      throw new Error('No phase row was written');
    }
    testData.trackProfileForCleanup(row.profileId);

    const data = await loadStoredData(row.id);
    expect(data).toEqual({ phaseId: 'initial', description: 'Kept' });
    expect(await loadLinks(row.id)).toEqual([
      { formSchemaId, type: ProcessPhaseFormSchemaType.PROPOSAL },
    ]);
  });
});

describe.concurrent('blob phase conversion', () => {
  it('links no form for a blob phase that stores form keys but no pointer', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, instanceId, formSchemaId } = await setUpPhaseForm(
      task,
      onTestFinished,
    );
    await testData.removePhaseRows(instanceId);

    const [row] = await db.transaction((tx) =>
      reconcilePhases({
        tx,
        processInstanceId: instanceId,
        existing: [],
        phases: getBlobPhases({
          phases: [
            {
              phaseId: 'initial',
              name: 'Initial',
              unlistedProposalFormSchemaIds: [formSchemaId],
              formSchemas: [{ type: 'proposal', formSchemaId }],
              reviewFormSchema: OTHER_FORM,
            },
          ],
        }),
      }),
    );
    if (!row) {
      throw new Error('No phase row was written');
    }
    testData.trackProfileForCleanup(row.profileId);

    expect(await loadLinks(row.id)).toEqual([]);
    expect(await loadStoredData(row.id)).toEqual({ phaseId: 'initial' });
  });
});

const setUpMalformedProposalForm = async (
  task: { id: string },
  onTestFinished: (fn: () => void | Promise<void>) => void,
) => {
  const { testData, instanceId, phaseRowId } = await setUpPhaseForm(
    task,
    onTestFinished,
  );
  const proposalForm = await testData.createFormSchema({
    processInstanceId: instanceId,
    name: 'Malformed form',
    schema: MALFORMED_FORM,
  });
  const rubric = await testData.createFormSchema({
    processInstanceId: instanceId,
    name: 'Rubric',
    schema: OTHER_FORM,
  });
  await insertLink({ phaseRowId, formSchemaId: proposalForm.id });
  await insertLink({
    phaseRowId,
    formSchemaId: rubric.id,
    type: ProcessPhaseFormSchemaType.REVIEW,
  });
  return {
    instanceId,
    phaseRowId,
    proposalFormId: proposalForm.id,
    rubricId: rubric.id,
  };
};

const setUpPhaseForm = async (
  task: { id: string },
  onTestFinished: (fn: () => void | Promise<void>) => void,
) => {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const decisionSetup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const instanceId = decisionSetup.instance.instance.id;
  const [row] = await listPhases({ db, processInstanceId: instanceId });
  if (!row) {
    throw new Error(`Instance ${instanceId} has no phase rows`);
  }
  const formSchema = await testData.createFormSchema({
    processInstanceId: instanceId,
    name: 'Phase form',
    schema: PHASE_FORM,
  });
  return {
    testData,
    instanceId,
    phaseRowId: row.id,
    formSchemaId: formSchema.id,
  };
};

const insertLink = ({
  phaseRowId,
  formSchemaId,
  type = ProcessPhaseFormSchemaType.PROPOSAL,
}: {
  phaseRowId: string;
  formSchemaId: string;
  type?: ProcessPhaseFormSchemaType;
}) =>
  db.insert(processPhaseFormSchemas).values({
    processPhaseId: phaseRowId,
    formSchemaId,
    type,
  });

const storePointer = ({
  phaseRowId,
  formSchemaId,
}: {
  phaseRowId: string;
  formSchemaId: string;
}) => storeDataKeys({ phaseRowId, keys: { formSchemaId } });

const storeDataKeys = ({
  phaseRowId,
  keys,
}: {
  phaseRowId: string;
  keys: Record<string, unknown>;
}) =>
  db
    .update(processPhases)
    .set({
      data: sql`${processPhases.data} || ${JSON.stringify(keys)}::jsonb`,
    })
    .where(eq(processPhases.id, phaseRowId));

const loadLinks = (phaseRowId: string) =>
  db.query.processPhaseFormSchemas.findMany({
    where: { processPhaseId: phaseRowId },
    columns: { formSchemaId: true, type: true },
  });

const loadStoredData = async (phaseRowId: string) =>
  (
    await db.query.processPhases.findFirst({
      where: { id: phaseRowId },
      columns: { data: true },
    })
  )?.data;

const updateFirstPhaseDescription = (instanceId: string) =>
  db.transaction(async (tx) => {
    const existing = await listPhases({
      db: tx,
      processInstanceId: instanceId,
    });
    await reconcilePhases({
      tx,
      processInstanceId: instanceId,
      existing,
      phases: existing.map((row, index) => ({
        ...row.data,
        phaseId: row.data.phaseId ?? row.slug,
        name: row.name,
        formSchemas: row.formSchemas,
        ...(index === 0 && { description: 'Changed' }),
      })),
    });
  });

const loadPhaseRow = async ({
  instanceId,
  phaseRowId,
}: {
  instanceId: string;
  phaseRowId: string;
}) => {
  const rows = await listPhases({ db, processInstanceId: instanceId });
  const phase = rows.find(({ id }) => id === phaseRowId);
  if (!phase) {
    throw new Error(`Phase row ${phaseRowId} was not loaded`);
  }
  return phase;
};

const setup = async (
  task: { id: string },
  onTestFinished: (fn: () => void | Promise<void>) => void,
) => {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const decisionSetup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });

  const taken = randomUUID().slice(0, 8);
  const [occupier] = await db
    .insert(profiles)
    .values({ type: EntityType.PHASE, name: 'Occupier', slug: taken })
    .returning({ id: profiles.id });
  if (!occupier) {
    throw new Error('Failed to occupy a slug');
  }
  testData.trackProfileForCleanup(occupier.id);

  return {
    instanceId: decisionSetup.instance.instance.id,
    testData,
    taken,
  };
};
