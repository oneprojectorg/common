import { describe, expect, it } from 'vitest';

import type { FormJsonSchema } from '../types';
import { getPhaseFormSchema } from './getPhaseFormSchema';

const phaseRubric: FormJsonSchema = {
  type: 'object',
  properties: { viability: { type: 'integer' } },
};

const instanceRubric: FormJsonSchema = {
  type: 'object',
  properties: { impact: { type: 'integer' } },
};

describe('getPhaseFormSchema', () => {
  it('returns the review form of the named phase', () => {
    const instanceData = {
      phases: [
        { phaseId: 'feasibility', reviewFormSchema: phaseRubric },
        { phaseId: 'community' },
      ],
    };

    expect(
      getPhaseFormSchema({
        phases: instanceData.phases,
        phaseId: 'feasibility',
        type: 'review',
      }),
    ).toBe(phaseRubric);
  });

  it('returns null for a phase with no review form, even when the instance data stores one', () => {
    const instanceData = {
      rubricTemplate: instanceRubric,
      phases: [
        { phaseId: 'feasibility', reviewFormSchema: phaseRubric },
        { phaseId: 'community' },
      ],
    };

    expect(
      getPhaseFormSchema({
        phases: instanceData.phases,
        phaseId: 'community',
        type: 'review',
      }),
    ).toBeNull();
  });

  it('returns null for an unknown phase and when no phase is named', () => {
    const instanceData = {
      rubricTemplate: instanceRubric,
      phases: [{ phaseId: 'review', reviewFormSchema: phaseRubric }],
    };

    expect(
      getPhaseFormSchema({
        phases: instanceData.phases,
        phaseId: 'nope',
        type: 'review',
      }),
    ).toBeNull();
    expect(
      getPhaseFormSchema({
        phases: instanceData.phases,
        phaseId: undefined,
        type: 'review',
      }),
    ).toBeNull();
    expect(
      getPhaseFormSchema({ phaseId: 'review', type: 'review' }),
    ).toBeNull();
  });
});
