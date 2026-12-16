import { describe, expect, it } from 'vitest';

import type { RubricTemplateSchema } from '../types';
import { getPhaseRubricTemplate } from './phaseTemplates';

const phaseRubric: RubricTemplateSchema = {
  type: 'object',
  properties: { viability: { type: 'integer' } },
};

const instanceRubric: RubricTemplateSchema = {
  type: 'object',
  properties: { impact: { type: 'integer' } },
};

describe('getPhaseRubricTemplate', () => {
  it('returns the rubric of the named phase', () => {
    const instanceData = {
      phases: [
        { phaseId: 'feasibility', rubricTemplate: phaseRubric },
        { phaseId: 'community' },
      ],
    };

    expect(getPhaseRubricTemplate(instanceData, 'feasibility')).toBe(
      phaseRubric,
    );
  });

  it('returns null for a phase with no rubric, even when the instance data stores one', () => {
    const instanceData = {
      rubricTemplate: instanceRubric,
      phases: [
        { phaseId: 'feasibility', rubricTemplate: phaseRubric },
        { phaseId: 'community' },
      ],
    };

    expect(getPhaseRubricTemplate(instanceData, 'community')).toBeNull();
  });

  it('returns null for an unknown phase and when no phase is named', () => {
    const instanceData = {
      rubricTemplate: instanceRubric,
      phases: [{ phaseId: 'review', rubricTemplate: phaseRubric }],
    };

    expect(getPhaseRubricTemplate(instanceData, 'nope')).toBeNull();
    expect(getPhaseRubricTemplate(instanceData, undefined)).toBeNull();
    expect(getPhaseRubricTemplate({}, 'review')).toBeNull();
  });
});
