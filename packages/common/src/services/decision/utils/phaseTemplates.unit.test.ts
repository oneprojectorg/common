import { describe, expect, it } from 'vitest';

import type { FormJsonSchema } from '../types';
import { getPhaseReviewFormSchema } from './phaseTemplates';

const phaseRubric: FormJsonSchema = {
  type: 'object',
  properties: { viability: { type: 'integer' } },
};

const instanceRubric: FormJsonSchema = {
  type: 'object',
  properties: { impact: { type: 'integer' } },
};

describe('getPhaseReviewFormSchema', () => {
  it('returns the rubric of the named phase', () => {
    const instanceData = {
      phases: [
        { phaseId: 'feasibility', reviewFormSchema: phaseRubric },
        { phaseId: 'community' },
      ],
    };

    expect(getPhaseReviewFormSchema(instanceData, 'feasibility')).toBe(
      phaseRubric,
    );
  });

  it('returns null for a phase with no rubric, even when the instance data stores one', () => {
    const instanceData = {
      rubricTemplate: instanceRubric,
      phases: [
        { phaseId: 'feasibility', reviewFormSchema: phaseRubric },
        { phaseId: 'community' },
      ],
    };

    expect(getPhaseReviewFormSchema(instanceData, 'community')).toBeNull();
  });

  it('returns null for an unknown phase and when no phase is named', () => {
    const instanceData = {
      rubricTemplate: instanceRubric,
      phases: [{ phaseId: 'review', reviewFormSchema: phaseRubric }],
    };

    expect(getPhaseReviewFormSchema(instanceData, 'nope')).toBeNull();
    expect(getPhaseReviewFormSchema(instanceData, undefined)).toBeNull();
    expect(getPhaseReviewFormSchema({}, 'review')).toBeNull();
  });
});
