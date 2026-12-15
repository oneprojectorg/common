import { describe, expect, it } from 'vitest';

import type { ProposalTemplateSchema } from '../types';
import { isPhaseReady } from './phaseReadiness';

describe('isPhaseReady', () => {
  const dated = {
    startDate: '2026-01-01T00:00:00.000Z',
    endDate: '2026-01-31T00:00:00.000Z',
  };
  const rubric = { properties: { clarity: {} } };
  const emptyRubric = { properties: {} };
  const proposalForm: ProposalTemplateSchema = {
    type: 'object',
    required: ['title'],
    properties: {
      title: { type: 'string', title: 'Title', 'x-format': 'short-text' },
      summary: { type: 'string', title: 'Summary', 'x-format': 'long-text' },
    },
  };

  it('needs both dates', () => {
    expect(
      isPhaseReady({
        phase: { ...dated, endDate: undefined },
        decision: {},
        proposalForm: null,
      }),
    ).toBe(false);
    expect(
      isPhaseReady({
        phase: { ...dated, startDate: null },
        decision: {},
        proposalForm: null,
      }),
    ).toBe(false);
    expect(
      isPhaseReady({ phase: dated, decision: {}, proposalForm: null }),
    ).toBe(true);
  });

  it('needs a valid form on a phase that collects or develops proposals', () => {
    for (const proposals of [{ submit: true }, { develop: true }]) {
      const phase = { ...dated, rules: { proposals } };

      expect(isPhaseReady({ phase, decision: {}, proposalForm: null })).toBe(
        false,
      );
      expect(
        isPhaseReady({
          phase,
          decision: {},
          proposalForm: { ...proposalForm, required: [] },
        }),
      ).toBe(false);
      expect(isPhaseReady({ phase, decision: {}, proposalForm })).toBe(true);
    }
  });

  it('ignores the form on a phase that collects no proposals', () => {
    expect(
      isPhaseReady({
        phase: { ...dated, rules: { voting: { submit: true } } },
        decision: {},
        proposalForm: null,
      }),
    ).toBe(true);
  });

  it('needs a criterion on a review phase', () => {
    const reviewing = { ...dated, rules: { reviews: { submit: true } } };

    expect(isPhaseReady({ phase: reviewing, decision: {}, proposalForm })).toBe(
      false,
    );
    expect(
      isPhaseReady({
        phase: reviewing,
        decision: { rubricTemplate: emptyRubric },
        proposalForm: null,
      }),
    ).toBe(false);
    expect(
      isPhaseReady({
        phase: reviewing,
        decision: { rubricTemplate: rubric },
        proposalForm: null,
      }),
    ).toBe(true);
  });

  it("takes a review phase's own rubric over the decision's", () => {
    const reviewing = { ...dated, rules: { reviews: { submit: true } } };

    expect(
      isPhaseReady({
        phase: { ...reviewing, rubricTemplate: emptyRubric },
        decision: { rubricTemplate: rubric },
        proposalForm: null,
      }),
    ).toBe(false);
    expect(
      isPhaseReady({
        phase: { ...reviewing, rubricTemplate: rubric },
        decision: {},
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
        phase: both,
        decision: { rubricTemplate: rubric },
        proposalForm: null,
      }),
    ).toBe(false);
    expect(
      isPhaseReady({
        phase: both,
        decision: { rubricTemplate: rubric },
        proposalForm,
      }),
    ).toBe(true);
  });
});
