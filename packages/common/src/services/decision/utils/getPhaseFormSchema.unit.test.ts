import { describe, expect, it } from 'vitest';

import { ConflictError } from '../../../utils/error';
import type { FormJsonSchema } from '../types';
import { getPhaseFormSchema } from './getPhaseFormSchema';

const proposalForm: FormJsonSchema = {
  type: 'object',
  properties: { title: { type: 'string' } },
};

const phaseRubric: FormJsonSchema = {
  type: 'object',
  properties: { viability: { type: 'integer' } },
};

const instanceRubric: FormJsonSchema = {
  type: 'object',
  properties: { impact: { type: 'integer' } },
};

const phases = [
  {
    phaseId: 'feasibility',
    formSchemas: [
      {
        type: 'proposal' as const,
        formSchemaId: '00000000-0000-4000-8000-000000000001',
        schema: proposalForm,
      },
      {
        type: 'review' as const,
        formSchemaId: '00000000-0000-4000-8000-000000000002',
        schema: phaseRubric,
      },
    ],
  },
  { phaseId: 'community', formSchemas: [] },
  { phaseId: 'unloaded' },
];

describe('getPhaseFormSchema', () => {
  it('returns the form of each type from the links of the named phase', () => {
    expect(
      getPhaseFormSchema({ phases, phaseId: 'feasibility', type: 'proposal' }),
    ).toBe(proposalForm);
    expect(
      getPhaseFormSchema({ phases, phaseId: 'feasibility', type: 'review' }),
    ).toBe(phaseRubric);
  });

  it('returns null for a phase with no link of the type, even when the instance data stores a form', () => {
    const instanceData = { rubricTemplate: instanceRubric, phases };

    for (const phaseId of ['community', 'unloaded']) {
      for (const type of ['proposal', 'review'] as const) {
        expect(
          getPhaseFormSchema({ phases: instanceData.phases, phaseId, type }),
        ).toBeNull();
      }
    }
  });

  it('returns null for an unknown phase and when no phase is named', () => {
    expect(
      getPhaseFormSchema({ phases, phaseId: 'nope', type: 'review' }),
    ).toBeNull();
    expect(
      getPhaseFormSchema({ phases, phaseId: undefined, type: 'review' }),
    ).toBeNull();
    expect(
      getPhaseFormSchema({ phaseId: 'feasibility', type: 'review' }),
    ).toBeNull();
  });

  it('throws a conflict when the phase has two links of the type', () => {
    expect(() =>
      getPhaseFormSchema({
        phases: [
          {
            phaseId: 'review',
            formSchemas: [
              {
                type: 'review',
                formSchemaId: '00000000-0000-4000-8000-000000000003',
                schema: phaseRubric,
              },
              {
                type: 'review',
                formSchemaId: '00000000-0000-4000-8000-000000000004',
                schema: instanceRubric,
              },
            ],
          },
        ],
        phaseId: 'review',
        type: 'review',
      }),
    ).toThrow(ConflictError);
  });
});
