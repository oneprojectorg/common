import { describe, expect, it } from 'vitest';

import type { FormJsonSchema } from '../types';
import { isPhaseReady } from './phaseReadiness';

describe('isPhaseReady', () => {
  const dated = {
    startDate: '2026-01-01T00:00:00.000Z',
    endDate: '2026-01-31T00:00:00.000Z',
  };
  const reviewLink = (schema: FormJsonSchema) => [
    {
      type: 'review' as const,
      formSchemaId: '00000000-0000-4000-8000-000000000001',
      schema,
    },
  ];
  const rubric = reviewLink({ type: 'object', properties: { clarity: {} } });
  const emptyRubric = reviewLink({ type: 'object', properties: {} });
  const title = { type: 'string', title: 'Title', 'x-format': 'short-text' };
  const proposalForm: FormJsonSchema = {
    type: 'object',
    required: ['title'],
    properties: {
      title,
      summary: { type: 'string', title: 'Summary', 'x-format': 'long-text' },
    },
  };

  it('needs both dates', () => {
    expect(
      isPhaseReady({
        phase: { ...dated, endDate: undefined },
        proposalForm: null,
      }),
    ).toBe(false);
    expect(
      isPhaseReady({
        phase: { ...dated, startDate: null },
        proposalForm: null,
      }),
    ).toBe(false);
    expect(isPhaseReady({ phase: dated, proposalForm: null })).toBe(true);
  });

  it('needs a valid form on a phase that collects or develops proposals', () => {
    for (const proposals of [{ submit: true }, { develop: true }]) {
      const phase = { ...dated, rules: { proposals } };

      expect(isPhaseReady({ phase, proposalForm: null })).toBe(false);
      expect(
        isPhaseReady({
          phase,
          proposalForm: { ...proposalForm, required: [] },
        }),
      ).toBe(false);
      expect(isPhaseReady({ phase, proposalForm })).toBe(true);
      expect(
        isPhaseReady({
          phase,
          proposalForm: { ...proposalForm, properties: { title } },
        }),
      ).toBe(true);
    }
  });

  it('ignores the form on a phase that collects no proposals', () => {
    expect(
      isPhaseReady({
        phase: { ...dated, rules: { voting: { submit: true } } },
        proposalForm: null,
      }),
    ).toBe(true);
  });

  it("needs a criterion in a review phase's own rubric", () => {
    const reviewing = { ...dated, rules: { reviews: { submit: true } } };

    expect(isPhaseReady({ phase: reviewing, proposalForm })).toBe(false);
    expect(
      isPhaseReady({
        phase: { ...reviewing, formSchemas: emptyRubric },
        proposalForm: null,
      }),
    ).toBe(false);
    expect(
      isPhaseReady({
        phase: { ...reviewing, formSchemas: rubric },
        proposalForm: null,
      }),
    ).toBe(true);
  });

  it('needs both forms on a phase that collects proposals and reviews them', () => {
    const both = {
      ...dated,
      rules: { proposals: { submit: true }, reviews: { submit: true } },
    };

    expect(
      isPhaseReady({
        phase: { ...both, formSchemas: rubric },
        proposalForm: null,
      }),
    ).toBe(false);
    expect(
      isPhaseReady({
        phase: { ...both, formSchemas: rubric },
        proposalForm,
      }),
    ).toBe(true);
  });
});
