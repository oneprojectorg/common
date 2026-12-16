import { TestDecisionsDataManager } from '@op/common/testing';
import type { AmountUnit } from '@op/types/amountUnit';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { NotFoundError } from '../../utils';
import { resolveVoterBudgetUnit } from './resolveVoterBudgetUnit';
import type { PhaseInstanceData } from './schemas/instanceData';
import type { FormJsonSchema } from './types';

const USD: AmountUnit = { kind: 'currency', code: 'USD' };
const DOTS: AmountUnit = { kind: 'custom', label: 'dots' };
const POINTS: AmountUnit = { kind: 'custom', label: 'points' };

const template = (
  cost?: NonNullable<FormJsonSchema['properties']>[string],
): FormJsonSchema => ({
  type: 'object',
  properties: {
    title: { type: 'string', title: 'Title' },
    ...(cost ? { cost } : {}),
  },
});

const usdTemplate = template({
  type: 'object',
  title: 'Cost',
  'x-format': 'money',
  properties: {
    amount: { type: 'number' },
    currency: { type: 'string', default: 'USD' },
  },
});
const dotsTemplate = template({ type: 'number', 'x-unit': DOTS });
const pointsTemplate = template({ type: 'number', 'x-unit': POINTS });
const unpricedTemplate = template();

async function setUp({
  task,
  onTestFinished,
}: {
  task: { id: string };
  onTestFinished: (fn: () => void | Promise<void>) => void;
}) {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const setup = await testData.createDecisionSetup({ instanceCount: 1 });
  const processInstanceId = setup.instance.instance.id;

  const createForm = async (schema: FormJsonSchema) =>
    (
      await testData.createFormSchema({
        processInstanceId,
        name: 'Entry',
        schema,
      })
    ).id;

  const resolveUnit = ({
    phases,
    instanceFormSchema,
  }: {
    phases: PhaseInstanceData[];
    instanceFormSchema?: FormJsonSchema;
  }) =>
    resolveVoterBudgetUnit({
      instance: {
        instanceData: instanceFormSchema
          ? { proposalTemplate: instanceFormSchema }
          : {},
        processId: null,
        phases,
      },
      phaseId: 'voting',
      voterCostField: 'cost',
    });

  return { createForm, resolveUnit };
}

describe.concurrent('resolveVoterBudgetUnit', () => {
  it('takes the unit from the form of the voting phase over the form of an earlier phase', async (context) => {
    const { createForm, resolveUnit } = await setUp(context);
    const [usdForm, dotsForm] = await Promise.all([
      createForm(usdTemplate),
      createForm(dotsTemplate),
    ]);

    const unit = await resolveUnit({
      phases: [
        {
          phaseId: 'submission',
          formSchemas: [
            { type: 'proposal', formSchemaId: dotsForm, schema: dotsTemplate },
          ],
        },
        {
          phaseId: 'voting',
          formSchemas: [
            { type: 'proposal', formSchemaId: usdForm, schema: usdTemplate },
          ],
        },
      ],
      instanceFormSchema: pointsTemplate,
    });

    expect(unit).toEqual(USD);
  });

  it('takes the unit from the form of an earlier phase when the voting phase names none', async (context) => {
    const { createForm, resolveUnit } = await setUp(context);
    const usdForm = await createForm(usdTemplate);

    const unit = await resolveUnit({
      phases: [
        {
          phaseId: 'submission',
          formSchemas: [
            { type: 'proposal', formSchemaId: usdForm, schema: usdTemplate },
          ],
        },
        { phaseId: 'review' },
        { phaseId: 'voting' },
      ],
      instanceFormSchema: pointsTemplate,
    });

    expect(unit).toEqual(USD);
  });

  it('searches further back when the nearest form does not price the cost field', async (context) => {
    const { createForm, resolveUnit } = await setUp(context);
    const [usdForm, unpricedForm] = await Promise.all([
      createForm(usdTemplate),
      createForm(unpricedTemplate),
    ]);

    const unit = await resolveUnit({
      phases: [
        {
          phaseId: 'submission',
          formSchemas: [
            { type: 'proposal', formSchemaId: usdForm, schema: usdTemplate },
          ],
        },
        {
          phaseId: 'develop',
          formSchemas: [
            {
              type: 'proposal',
              formSchemaId: unpricedForm,
              schema: unpricedTemplate,
            },
          ],
        },
        { phaseId: 'voting' },
      ],
      instanceFormSchema: pointsTemplate,
    });

    expect(unit).toEqual(USD);
  });

  it('passes over a proposal template stored on a phase that names no form', async (context) => {
    const { createForm, resolveUnit } = await setUp(context);
    const usdForm = await createForm(usdTemplate);
    // A phase read from its row still carries any `proposalTemplate` key stored in its data.
    const storedPhase = { phaseId: 'develop', proposalTemplate: dotsTemplate };

    const unit = await resolveUnit({
      phases: [
        {
          phaseId: 'submission',
          formSchemas: [
            { type: 'proposal', formSchemaId: usdForm, schema: usdTemplate },
          ],
        },
        storedPhase,
        { phaseId: 'voting' },
      ],
      instanceFormSchema: pointsTemplate,
    });

    expect(unit).toEqual(USD);
  });

  it('does not search the phases after the voting phase', async (context) => {
    const { createForm, resolveUnit } = await setUp(context);
    const usdForm = await createForm(usdTemplate);

    const unit = await resolveUnit({
      phases: [
        { phaseId: 'submission' },
        { phaseId: 'voting' },
        {
          phaseId: 'results',
          formSchemas: [
            { type: 'proposal', formSchemaId: usdForm, schema: usdTemplate },
          ],
        },
      ],
      instanceFormSchema: pointsTemplate,
    });

    expect(unit).toEqual(POINTS);
  });

  it('takes the unit from the instance template when no phase form prices the cost field', async (context) => {
    const { createForm, resolveUnit } = await setUp(context);
    const unpricedForm = await createForm(unpricedTemplate);

    const unit = await resolveUnit({
      phases: [
        {
          phaseId: 'submission',
          formSchemas: [
            {
              type: 'proposal',
              formSchemaId: unpricedForm,
              schema: unpricedTemplate,
            },
          ],
        },
        { phaseId: 'voting' },
      ],
      instanceFormSchema: pointsTemplate,
    });

    expect(unit).toEqual(POINTS);
  });

  it('returns no unit when neither a phase form nor the instance template prices the cost field', async (context) => {
    const { createForm, resolveUnit } = await setUp(context);
    const unpricedForm = await createForm(unpricedTemplate);

    const unit = await resolveUnit({
      phases: [
        {
          phaseId: 'submission',
          formSchemas: [
            {
              type: 'proposal',
              formSchemaId: unpricedForm,
              schema: unpricedTemplate,
            },
          ],
        },
        { phaseId: 'voting' },
      ],
      instanceFormSchema: unpricedTemplate,
    });

    expect(unit).toBeUndefined();
  });

  it('throws when a phase names a form row that does not exist', async (context) => {
    const { resolveUnit } = await setUp(context);

    await expect(
      resolveUnit({
        phases: [
          {
            phaseId: 'submission',
            formSchemas: [
              {
                type: 'proposal',
                formSchemaId: randomUUID(),
                schema: pointsTemplate,
              },
            ],
          },
          { phaseId: 'voting' },
        ],
        instanceFormSchema: pointsTemplate,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
