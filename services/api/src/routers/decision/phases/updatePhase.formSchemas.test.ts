import type { ProposalTemplateSchema } from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { ProcessStatus, ProposalStatus } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import {
  entrySchema,
  insertFormSchema,
  instanceTemplate,
  seedCollabFragments,
  setCurrentPhaseFormSchema,
} from '../../../test/helpers/formSchemaTestUtils';
import { loadPhaseRows } from '../../../test/helpers/phaseTestUtils';
import { createAuthenticatedCaller } from '../../../test/supabase-utils';

const FORM_WITHOUT_TITLE: ProposalTemplateSchema = {
  type: 'object',
  required: ['ballotDescription'],
  'x-field-order': ['ballotDescription'],
  properties: {
    ballotDescription: { type: 'string', 'x-format': 'long-text' },
  },
};

describe.concurrent('updatePhase: formSchemas', () => {
  it('creates the form row and points the phase at it when the form has no id', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, instanceId, initial } = await setupDecision(
      task,
      onTestFinished,
    );

    await adminCaller.decision.updatePhase({
      phaseId: initial.id,
      data: { formSchemas: [{ schema: entrySchema }] },
    });

    const [row] = await loadFormRows(instanceId);
    expect(row).toMatchObject({ name: 'Proposal', schema: entrySchema });
    expect(await loadPhaseData(initial.id)).toMatchObject({
      formSchemaId: row?.id,
    });
  });

  it('gives the client the new row id through getPhaseFormSchemas', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, instanceId, initial } = await setupDecision(
      task,
      onTestFinished,
    );

    await adminCaller.decision.updatePhase({
      phaseId: initial.id,
      data: { formSchemas: [{ schema: entrySchema }] },
    });

    const [row] = await loadFormRows(instanceId);
    expect(
      await adminCaller.decision.getPhaseFormSchemas({
        processInstanceId: instanceId,
        phaseId: 'initial',
        type: 'proposal',
      }),
    ).toEqual({
      formSchemas: [
        {
          id: row?.id,
          name: 'Proposal',
          type: 'proposal',
          schema: entrySchema,
        },
      ],
    });
  });

  it("writes a proposal of the phase under the row and validates its submit against the row's required fields", async ({
    task,
    onTestFinished,
  }) => {
    const { testData, setup, adminCaller, instanceId, initial } =
      await setupDecision(task, onTestFinished);

    await adminCaller.decision.updatePhase({
      phaseId: initial.id,
      data: { formSchemas: [{ schema: entrySchema }] },
    });
    const [row] = await loadFormRows(instanceId);
    await adminCaller.decision.updateDecisionInstance({
      instanceId,
      status: ProcessStatus.PUBLISHED,
    });

    const [complete, missingBallotDescription] = await Promise.all([
      testData.createProposal({
        userEmail: setup.userEmail,
        processInstanceId: instanceId,
        proposalData: { title: 'Complete entry' },
      }),
      testData.createProposal({
        userEmail: setup.userEmail,
        processInstanceId: instanceId,
        proposalData: { title: 'Entry without ballot description' },
      }),
    ]);
    expect(complete.formSchemaId).toBe(row?.id);
    expect(missingBallotDescription.formSchemaId).toBe(row?.id);

    await Promise.all([
      seedCollabFragments(complete.id, {
        title: 'Complete entry',
        ballotDescription: 'A short description for the ballot',
      }),
      seedCollabFragments(missingBallotDescription.id, {
        title: 'Entry without ballot description',
      }),
    ]);

    // No summary, which only the instance template requires: still submits.
    const submitted = await adminCaller.decision.submitProposal({
      proposalId: complete.id,
    });
    expect(submitted.status).toBe(ProposalStatus.SUBMITTED);

    await expect(
      adminCaller.decision.submitProposal({
        proposalId: missingBallotDescription.id,
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });

  it('changes the row in place when the form has the id of the phase form', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, instanceId, initial } = await setupDecision(
      task,
      onTestFinished,
    );
    await adminCaller.decision.updatePhase({
      phaseId: initial.id,
      data: { formSchemas: [{ schema: entrySchema }] },
    });
    const [created] = await loadFormRows(instanceId);
    if (!created) {
      throw new Error('Expected the phase form row');
    }

    await adminCaller.decision.updatePhase({
      phaseId: initial.id,
      data: { formSchemas: [{ id: created.id, schema: instanceTemplate }] },
    });

    expect(await loadFormRows(instanceId)).toEqual([
      { ...created, schema: instanceTemplate },
    ]);
    expect(await loadPhaseData(initial.id)).toMatchObject({
      formSchemaId: created.id,
    });
  });

  it('stores the trimmed name a create sends', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, instanceId, initial } = await setupDecision(
      task,
      onTestFinished,
    );

    await adminCaller.decision.updatePhase({
      phaseId: initial.id,
      data: { formSchemas: [{ name: '  Idea form  ', schema: entrySchema }] },
    });

    expect(await loadFormRows(instanceId)).toMatchObject([
      { name: 'Idea form' },
    ]);
  });

  it('changes the name when an update sends one and keeps it when an update sends none', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, instanceId, initial } = await setupDecision(
      task,
      onTestFinished,
    );
    await adminCaller.decision.updatePhase({
      phaseId: initial.id,
      data: { formSchemas: [{ name: 'Idea form', schema: entrySchema }] },
    });
    const [created] = await loadFormRows(instanceId);
    if (!created) {
      throw new Error('Expected the phase form row');
    }

    await adminCaller.decision.updatePhase({
      phaseId: initial.id,
      data: {
        formSchemas: [
          { id: created.id, name: 'Application form', schema: entrySchema },
        ],
      },
    });
    expect(await loadFormRows(instanceId)).toMatchObject([
      { id: created.id, name: 'Application form' },
    ]);

    await adminCaller.decision.updatePhase({
      phaseId: initial.id,
      data: { formSchemas: [{ id: created.id, schema: instanceTemplate }] },
    });
    expect(await loadFormRows(instanceId)).toMatchObject([
      { id: created.id, name: 'Application form', schema: instanceTemplate },
    ]);
  });

  it.for([
    { name: '', reason: 'is empty' },
    { name: '   ', reason: 'is only whitespace' },
    { name: 'a'.repeat(257), reason: 'is longer than 256 characters' },
  ])(
    'refuses a form name that $reason',
    async ({ name }, { task, onTestFinished }) => {
      const { adminCaller, instanceId, initial } = await setupDecision(
        task,
        onTestFinished,
      );

      await expect(
        adminCaller.decision.updatePhase({
          phaseId: initial.id,
          data: { formSchemas: [{ name, schema: entrySchema }] },
        }),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
      expect(await loadFormRows(instanceId)).toEqual([]);
    },
  );

  it('refuses a form with no id on a decision that is not a draft', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, instanceId, initial } = await setupDecision(
      task,
      onTestFinished,
      ProcessStatus.PUBLISHED,
    );

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: { formSchemas: [{ schema: entrySchema }] },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ConflictError' } });
    expect(await loadFormRows(instanceId)).toEqual([]);
    expect(await loadPhaseData(initial.id)).not.toHaveProperty('formSchemaId');
  });

  it('changes the row in place on a decision that is not a draft', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, instanceId, initial } = await setupDecision(
      task,
      onTestFinished,
      ProcessStatus.PUBLISHED,
    );
    const row = await insertFormSchema({
      processInstanceId: instanceId,
      name: 'Proposal',
      schema: entrySchema,
    });
    await setCurrentPhaseFormSchema(instanceId, row.id);

    await adminCaller.decision.updatePhase({
      phaseId: initial.id,
      data: { formSchemas: [{ id: row.id, schema: instanceTemplate }] },
    });

    expect(await loadFormRows(instanceId)).toEqual([
      { ...row, schema: instanceTemplate },
    ]);
    expect(await loadPhaseData(initial.id)).toMatchObject({
      formSchemaId: row.id,
    });
  });

  it('refuses two forms', async ({ task, onTestFinished }) => {
    const { adminCaller, instanceId, initial } = await setupDecision(
      task,
      onTestFinished,
    );

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: {
          formSchemas: [{ schema: entrySchema }, { schema: instanceTemplate }],
        },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    expect(await loadFormRows(instanceId)).toEqual([]);
  });

  it('refuses a form with no id when the phase already has a form row', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, instanceId, initial } = await setupDecision(
      task,
      onTestFinished,
    );
    await adminCaller.decision.updatePhase({
      phaseId: initial.id,
      data: { formSchemas: [{ schema: entrySchema }] },
    });
    const before = await loadFormRows(instanceId);

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: { formSchemas: [{ schema: instanceTemplate }] },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ConflictError' } });
    expect(await loadFormRows(instanceId)).toEqual(before);
  });

  it('refuses the id of the form of another phase', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, instanceId, initial, final } = await setupDecision(
      task,
      onTestFinished,
    );
    await adminCaller.decision.updatePhase({
      phaseId: initial.id,
      data: { formSchemas: [{ schema: entrySchema }] },
    });
    await adminCaller.decision.updatePhase({
      phaseId: final.id,
      data: { formSchemas: [{ schema: entrySchema }] },
    });
    const finalFormSchemaId = await loadFormSchemaId(final.id);
    const before = await loadFormRows(instanceId);

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: {
          formSchemas: [{ id: finalFormSchemaId, schema: instanceTemplate }],
        },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    expect(await loadFormRows(instanceId)).toEqual(before);
  });

  it('refuses the id of a form of another decision', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, adminCaller, initial } = await setupDecision(
      task,
      onTestFinished,
    );
    const other = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const otherRow = await insertFormSchema({
      processInstanceId: other.instance.instance.id,
      name: 'Other form',
      schema: entrySchema,
    });

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: { formSchemas: [{ id: otherRow.id, schema: instanceTemplate }] },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    expect(await loadFormRows(other.instance.instance.id)).toEqual([otherRow]);
    expect(await loadPhaseData(initial.id)).not.toHaveProperty('formSchemaId');
  });

  it('does not change a row of another decision that the phase points at', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, adminCaller, instanceId, initial } = await setupDecision(
      task,
      onTestFinished,
    );
    const other = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const otherRow = await insertFormSchema({
      processInstanceId: other.instance.instance.id,
      name: 'Other form',
      schema: entrySchema,
    });
    await setCurrentPhaseFormSchema(instanceId, otherRow.id);

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: { formSchemas: [{ id: otherRow.id, schema: instanceTemplate }] },
      }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });
    expect(await loadFormRows(other.instance.instance.id)).toEqual([otherRow]);
  });

  it('refuses a form that is not a valid JSON Schema', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, instanceId, initial } = await setupDecision(
      task,
      onTestFinished,
    );

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: {
          formSchemas: [
            {
              schema: {
                ...entrySchema,
                properties: {
                  ...entrySchema.properties,
                  ballotDescription: { type: 'string', minLength: -1 },
                },
              },
            },
          ],
        },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    expect(await loadFormRows(instanceId)).toEqual([]);
  });

  it.for<{ form: string; schema: ProposalTemplateSchema }>([
    { form: 'has no title field', schema: FORM_WITHOUT_TITLE },
    {
      form: 'does not require its title',
      schema: { ...entrySchema, required: ['ballotDescription'] },
    },
  ])(
    'refuses a form that $form',
    async ({ schema }, { task, onTestFinished }) => {
      const { adminCaller, instanceId, initial } = await setupDecision(
        task,
        onTestFinished,
      );

      await expect(
        adminCaller.decision.updatePhase({
          phaseId: initial.id,
          data: { formSchemas: [{ schema }] },
        }),
      ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
      expect(await loadFormRows(instanceId)).toEqual([]);
    },
  );

  it('refuses a caller who is not a decision admin', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, setup, instanceId, initial } = await setupDecision(
      task,
      onTestFinished,
    );
    const member = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const memberCaller = await createAuthenticatedCaller(member.email);

    await expect(
      memberCaller.decision.updatePhase({
        phaseId: initial.id,
        data: { formSchemas: [{ schema: entrySchema }] },
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
    expect(await loadFormRows(instanceId)).toEqual([]);
  });

  it('leaves the phase name and data unchanged when the form of the same save is invalid', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, instanceId, initial } = await setupDecision(
      task,
      onTestFinished,
    );
    const dataBefore = await loadPhaseData(initial.id);

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: initial.id,
        name: 'Renamed',
        data: {
          description: 'Changed',
          formSchemas: [{ schema: FORM_WITHOUT_TITLE }],
        },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });

    expect(await loadFormRows(instanceId)).toEqual([]);
    expect(await loadPhaseData(initial.id)).toEqual(dataBefore);
    expect(await loadPhaseProfileName(initial.profileId)).toBe(initial.name);
  });

  it('leaves the phase and the form table unchanged when a later check of the same save fails', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, instanceId, initial } = await setupDecision(
      task,
      onTestFinished,
    );
    const dataBefore = await loadPhaseData(initial.id);

    // Settings with no settings schema fail inside the transaction, after the form row is written.
    await expect(
      adminCaller.decision.updatePhase({
        phaseId: initial.id,
        name: 'Renamed',
        data: {
          description: 'Changed',
          settings: { anything: true },
          formSchemas: [{ schema: entrySchema }],
        },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });

    expect(await loadFormRows(instanceId)).toEqual([]);
    expect(await loadPhaseData(initial.id)).toEqual(dataBefore);
    expect(await loadPhaseProfileName(initial.profileId)).toBe(initial.name);
  });
});

async function setupDecision(
  task: { id: string },
  onTestFinished: (fn: () => void | Promise<void>) => void,
  status?: ProcessStatus,
) {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    proposalTemplate: instanceTemplate,
    status,
  });
  const instanceId = setup.instance.instance.id;
  const adminCaller = await createAuthenticatedCaller(setup.userEmail);
  const [initial, final] = await loadPhaseRows(instanceId);
  if (!initial || !final) {
    throw new Error('Expected the template phase rows');
  }

  return { testData, setup, adminCaller, instanceId, initial, final };
}

const loadFormRows = (processInstanceId: string) =>
  db.query.formSchemas.findMany({ where: { processInstanceId } });

const loadPhaseData = async (phaseId: string) =>
  (
    await db.query.processPhases.findFirst({
      where: { id: phaseId },
      columns: { data: true },
    })
  )?.data;

const loadPhaseProfileName = async (profileId: string) =>
  (
    await db.query.profiles.findFirst({
      where: { id: profileId },
      columns: { name: true },
    })
  )?.name;

const loadFormSchemaId = async (phaseId: string) => {
  const data = await loadPhaseData(phaseId);
  if (
    typeof data !== 'object' ||
    data === null ||
    !('formSchemaId' in data) ||
    typeof data.formSchemaId !== 'string'
  ) {
    throw new Error(`Phase ${phaseId} has no form row`);
  }
  return data.formSchemaId;
};
