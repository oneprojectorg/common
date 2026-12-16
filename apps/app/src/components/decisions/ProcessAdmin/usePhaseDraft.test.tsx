// @vitest-environment jsdom
import type { DecisionPhase } from '@op/api/encoders';
import type { ProposalTemplateSchema } from '@op/common/client';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  addCriterion,
  createEmptyReviewFormSchema,
  updateCriterionLabel,
} from '../reviewFormSchema';
import { usePhaseDraft, usePhaseDraftStore } from './usePhaseDraft';

type SavedForm = { id: string | null; schema: ProposalTemplateSchema };

const { mutation, savedForms, formQueryInputs, invalidateFormSchemas } =
  vi.hoisted(() => {
    const mutation: {
      isPending: boolean;
      calls: {
        input: unknown;
        succeed: () => void;
        fail: () => void;
      }[];
    } = { isPending: false, calls: [] };
    /** The forms getPhaseFormSchemas returns for the phase, by type. */
    const savedForms: { proposal?: SavedForm; review?: SavedForm } = {};
    /** The input of each getPhaseFormSchemas query the hook reads. */
    const formQueryInputs: unknown[] = [];
    const invalidateFormSchemas = vi.fn(
      async (_input: unknown, _options: unknown) => {},
    );

    return { mutation, savedForms, formQueryInputs, invalidateFormSchemas };
  });

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({
      decision: { getPhaseFormSchemas: { invalidate: invalidateFormSchemas } },
    }),
    decision: {
      getPhaseFormSchemas: {
        useSuspenseQuery: (input: unknown) => {
          formQueryInputs.push(input);
          return [
            {
              formSchemas: (['proposal', 'review'] as const).flatMap((type) => {
                const saved = savedForms[type];
                return saved ? [{ ...saved, name: null, type }] : [];
              }),
            },
          ];
        },
      },
    },
  },
}));

vi.mock('./useSavePhase', () => ({
  useSavePhase: () => ({
    isPending: mutation.isPending,
    mutateAsync: (input: unknown) =>
      new Promise<void>((resolve, reject) => {
        mutation.calls.push({
          input,
          succeed: () => resolve(),
          fail: () => reject(new Error('save failed')),
        });
      }),
  }),
}));

const review: DecisionPhase = {
  id: 'row-review',
  slug: 'a1b2c3d4',
  phaseId: 'review',
  name: 'Review',
  startDate: '2026-03-01T00:00:00.000Z',
  endDate: '2026-03-20T00:00:00.000Z',
  rules: { reviews: { submit: true }, proposals: { submit: false } },
};

const renderDraft = (phase: DecisionPhase = review, canEdit = true) =>
  renderHook(
    (props: { phase: DecisionPhase; canEdit: boolean }) =>
      usePhaseDraft({
        slug: 'community-fund',
        processInstanceId: 'instance-1',
        ...props,
      }),
    { initialProps: { phase, canEdit } },
  );

afterEach(() => {
  usePhaseDraftStore.setState({ drafts: {}, sent: {} });
  delete savedForms.proposal;
  delete savedForms.review;
  formQueryInputs.length = 0;
  invalidateFormSchemas.mockClear();
  mutation.isPending = false;
  mutation.calls = [];
});

describe('usePhaseDraft', () => {
  it('sends only the fields that changed, with data fields under data', () => {
    const { result } = renderDraft();

    act(() =>
      result.current.setWindow({
        startDate: '2026-03-01T00:00:00.000Z',
        endDate: '2026-03-27T00:00:00.000Z',
      }),
    );
    act(() => result.current.editRules({ reviews: { allowRevisions: true } }));
    act(() => result.current.save());

    expect(mutation.calls.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          startDate: '2026-03-01T00:00:00.000Z',
          endDate: '2026-03-27T00:00:00.000Z',
          rulesPatch: { reviews: { allowRevisions: true } },
        },
      },
    ]);
  });

  it('keeps both ends of an edited window when one end matches the server', () => {
    const { result, rerender } = renderDraft();

    act(() =>
      result.current.setWindow({
        startDate: review.startDate,
        endDate: '2026-03-10T00:00:00.000Z',
      }),
    );
    rerender({
      phase: { ...review, startDate: '2026-03-15T00:00:00.000Z' },
      canEdit: true,
    });

    expect(result.current.values.window).toEqual({
      startDate: review.startDate,
      endDate: '2026-03-10T00:00:00.000Z',
    });
  });

  it('lays edited rules over rules saved elsewhere', () => {
    const { result, rerender } = renderDraft();

    act(() => result.current.editRules({ reviews: { allowRevisions: true } }));
    rerender({
      phase: {
        ...review,
        rules: {
          ...review.rules,
          reviews: { submit: true, openReviews: true },
        },
      },
      canEdit: true,
    });

    expect(result.current.values.rules.reviews).toEqual({
      submit: true,
      openReviews: true,
      allowRevisions: true,
    });
  });

  it('is clean once an edited rule is set back to unset', () => {
    const { result } = renderDraft();

    act(() => result.current.editRules({ reviews: { allowRevisions: true } }));
    expect(result.current.isDirty).toBe(true);

    act(() =>
      result.current.editRules({ reviews: { allowRevisions: undefined } }),
    );
    expect(result.current.isDirty).toBe(false);
  });

  it('forgets a rule set back to its saved value, so a change saved elsewhere shows', () => {
    const { result, rerender } = renderDraft();

    act(() => result.current.editRules({ reviews: { allowRevisions: true } }));
    act(() => result.current.editRules({ proposals: { submit: true } }));
    act(() => result.current.editRules({ proposals: { submit: false } }));
    rerender({
      phase: { ...review, rules: { ...review.rules, proposals: {} } },
      canEdit: true,
    });

    expect(result.current.values.rules.proposals).toEqual({});
    expect(result.current.values.rules.reviews).toEqual({
      submit: true,
      allowRevisions: true,
    });
  });

  it('forgets a saved rule while a rule edited during the save stays, so a later change elsewhere shows', async () => {
    const { result, rerender } = renderDraft();

    act(() =>
      result.current.editRules({ proposals: { defaults: { hidden: true } } }),
    );
    act(() => result.current.save());
    mutation.isPending = true;
    rerender({ phase: review, canEdit: true });
    act(() => result.current.editRules({ proposals: { edit: true } }));
    mutation.isPending = false;
    const savedRules = {
      ...review.rules,
      proposals: { submit: false, defaults: { hidden: true } },
    };
    rerender({ phase: { ...review, rules: savedRules }, canEdit: true });
    await act(async () => mutation.calls[0]?.succeed());
    rerender({
      phase: {
        ...review,
        rules: { ...savedRules, proposals: { submit: false, defaults: {} } },
      },
      canEdit: true,
    });

    expect(result.current.values.rules.proposals).toEqual({
      submit: false,
      edit: true,
      defaults: {},
    });
  });

  it('spends the sent rules on success though a rule was edited during the save', async () => {
    const { result, rerender } = renderDraft();

    act(() => result.current.editRules({ reviews: { openReviews: true } }));
    act(() => result.current.save());
    mutation.isPending = true;
    rerender({ phase: review, canEdit: true });
    act(() => result.current.editRules({ reviews: { allowRevisions: false } }));
    await act(async () => mutation.calls[0]?.succeed());
    mutation.isPending = false;
    rerender({ phase: review, canEdit: true });

    expect(result.current.values.rules.reviews).toEqual({
      submit: true,
      allowRevisions: false,
    });
  });

  it('keeps a rule edited during a save that the save did not send', async () => {
    const saved: DecisionPhase = {
      ...review,
      rules: { reviews: { submit: true, allowRevisions: true } },
    };
    const { result, rerender } = renderDraft(saved);

    act(() => result.current.editRules({ reviews: { openReviews: true } }));
    act(() => result.current.save());
    const changedElsewhere: DecisionPhase = {
      ...saved,
      rules: { reviews: { submit: true, allowRevisions: false } },
    };
    rerender({ phase: changedElsewhere, canEdit: true });
    act(() => result.current.editRules({ reviews: { allowRevisions: true } }));
    await act(async () => mutation.calls[0]?.succeed());
    rerender({
      phase: {
        ...saved,
        rules: {
          reviews: { submit: true, allowRevisions: false, openReviews: true },
        },
      },
      canEdit: true,
    });

    expect(result.current.values.rules.reviews?.allowRevisions).toBe(true);
    expect(result.current.isDirty).toBe(true);
  });

  it('keeps a picked review allocation whole when a refresh changes the saved one', () => {
    const saved: DecisionPhase = {
      ...review,
      rules: {
        reviews: { submit: true, policy: 'full_coverage', scope: 'all' },
      },
    };
    const { result, rerender } = renderDraft(saved);

    act(() =>
      result.current.editRules({
        reviews: { policy: 'single_reviewer', scope: 'all' },
      }),
    );
    rerender({
      phase: {
        ...saved,
        rules: {
          reviews: {
            submit: true,
            policy: 'full_coverage',
            scope: 'by_category',
          },
        },
      },
      canEdit: true,
    });
    act(() => result.current.save());

    expect(mutation.calls.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          rulesPatch: { reviews: { policy: 'single_reviewer', scope: 'all' } },
        },
      },
    ]);
  });

  it('keeps a review allocation picked during a save whole after the save lands', async () => {
    const withAllocation = (
      policy: 'full_coverage' | 'single_reviewer',
      scope: 'all' | 'by_category',
    ): DecisionPhase => ({
      ...review,
      rules: { reviews: { submit: true, policy, scope } },
    });
    const { result, rerender } = renderDraft(
      withAllocation('full_coverage', 'by_category'),
    );

    act(() =>
      result.current.editRules({
        reviews: { policy: 'full_coverage', scope: 'all' },
      }),
    );
    act(() => result.current.save());
    mutation.isPending = true;
    rerender({
      phase: withAllocation('full_coverage', 'by_category'),
      canEdit: true,
    });
    act(() =>
      result.current.editRules({
        reviews: { policy: 'single_reviewer', scope: 'all' },
      }),
    );
    await act(async () => mutation.calls[0]?.succeed());
    mutation.isPending = false;
    rerender({ phase: withAllocation('full_coverage', 'all'), canEdit: true });
    rerender({
      phase: withAllocation('full_coverage', 'by_category'),
      canEdit: true,
    });
    act(() => result.current.save());

    expect(mutation.calls[1]?.input).toEqual({
      phaseId: 'row-review',
      data: {
        rulesPatch: { reviews: { policy: 'single_reviewer', scope: 'all' } },
      },
    });
  });

  it('sends only the rules when only the rules changed', () => {
    const { result } = renderDraft();

    act(() => result.current.editRules({ reviews: { allowRevisions: true } }));
    act(() => result.current.save());

    expect(mutation.calls.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          rulesPatch: { reviews: { allowRevisions: true } },
        },
      },
    ]);
  });

  it('sends a removed rule as null, so the server removes it', () => {
    const { result } = renderDraft({
      ...review,
      rules: { reviews: { submit: true, openReviews: true } },
    });

    act(() =>
      result.current.editRules({ reviews: { openReviews: undefined } }),
    );
    act(() => result.current.save());

    expect(mutation.calls.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: { rulesPatch: { reviews: { openReviews: null } } },
      },
    ]);
  });

  it('leaves out the sections and defaults it did not change, even beside a rule set back', () => {
    const { result } = renderDraft({
      ...review,
      rules: { ...review.rules, proposals: { defaults: { hidden: true } } },
    });

    act(() =>
      result.current.editRules({
        proposals: { edit: true, defaults: { hidden: undefined } },
      }),
    );
    act(() =>
      result.current.editRules({ proposals: { defaults: { hidden: true } } }),
    );
    act(() => result.current.save());

    expect(mutation.calls.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: { rulesPatch: { proposals: { edit: true } } },
      },
    ]);
  });

  it('sends review policy and scope together, though one matches the saved rules', () => {
    const { result } = renderDraft({
      ...review,
      rules: {
        reviews: { submit: true, policy: 'full_coverage', scope: 'all' },
      },
    });

    act(() =>
      result.current.editRules({
        reviews: { policy: 'single_reviewer', scope: 'all' },
      }),
    );
    act(() => result.current.save());

    expect(mutation.calls.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          rulesPatch: { reviews: { policy: 'single_reviewer', scope: 'all' } },
        },
      },
    ]);
  });

  it('sends a results display edited beside another rule', () => {
    const { result } = renderDraft();

    act(() => result.current.editRules({ reviews: { allowRevisions: true } }));
    act(() => result.current.editRules({ results: { display: 'titles' } }));
    act(() => result.current.save());

    expect(mutation.calls.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          rulesPatch: {
            reviews: { allowRevisions: true },
            results: { display: 'titles' },
          },
        },
      },
    ]);
  });

  it('forgets a results display set back while another rule stays edited', () => {
    const { result } = renderDraft();

    act(() => result.current.editRules({ reviews: { allowRevisions: true } }));
    act(() => result.current.editRules({ results: { display: 'titles' } }));
    act(() => result.current.editRules({ results: { display: undefined } }));
    expect(result.current.isDirty).toBe(true);
    act(() => result.current.save());

    expect(mutation.calls.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          rulesPatch: { reviews: { allowRevisions: true } },
        },
      },
    ]);
  });

  it('keeps each phase’s unsaved draft apart from other phases and decisions', () => {
    const first = renderDraft();
    act(() => first.result.current.setName('Shortlist'));
    first.unmount();

    const otherPhase = renderHook(() =>
      usePhaseDraft({
        slug: 'community-fund',
        processInstanceId: 'instance-1',
        phase: { ...review, id: 'row-vote', phaseId: 'vote', name: 'Vote' },
        canEdit: true,
      }),
    );
    const otherDecision = renderHook(() =>
      usePhaseDraft({
        slug: 'city-budget',
        processInstanceId: 'instance-2',
        phase: review,
        canEdit: true,
      }),
    );
    const samePhase = renderDraft();

    expect(otherPhase.result.current.values.name).toBe('Vote');
    expect(otherDecision.result.current.values.name).toBe('Review');
    expect(samePhase.result.current.values.name).toBe('Shortlist');
  });

  it('spends a save that lands after the page has closed, so a later rename elsewhere shows', async () => {
    const first = renderDraft();
    act(() => first.result.current.setName('Shortlist'));
    act(() => first.result.current.save());
    first.unmount();
    await act(async () => mutation.calls[0]?.succeed());

    const back = renderDraft({ ...review, name: 'Final' });

    expect(back.result.current.values.name).toBe('Final');
    expect(back.result.current.isDirty).toBe(false);
  });

  it('keeps an undo made during a save when the page is opened again before it lands', async () => {
    const first = renderDraft();
    act(() => first.result.current.setName('Shortlist'));
    act(() => first.result.current.save());
    act(() => first.result.current.setName('Review'));
    first.unmount();

    const back = renderDraft();
    expect(back.result.current.isSaving).toBe(true);
    expect(back.result.current.values.name).toBe('Review');
    expect(back.result.current.hasUnsentChanges).toBe(true);

    back.rerender({ phase: { ...review, name: 'Shortlist' }, canEdit: true });
    await act(async () => mutation.calls[0]?.succeed());

    expect(back.result.current.values.name).toBe('Review');
    expect(back.result.current.isDirty).toBe(true);
  });

  it('spends saved rules after the page has closed', async () => {
    const first = renderDraft();
    act(() =>
      first.result.current.editRules({ reviews: { allowRevisions: true } }),
    );
    act(() => first.result.current.save());
    first.unmount();
    await act(async () => mutation.calls[0]?.succeed());

    const back = renderDraft({
      ...review,
      rules: { ...review.rules, reviews: { submit: true } },
    });

    expect(back.result.current.values.rules.reviews).toEqual({ submit: true });
    expect(back.result.current.isDirty).toBe(false);
  });

  it('keeps a failed save’s edits after the page has closed', async () => {
    const first = renderDraft();
    act(() => first.result.current.setName('Shortlist'));
    act(() => first.result.current.save());
    first.unmount();
    await act(async () => mutation.calls[0]?.fail());

    const back = renderDraft();

    expect(back.result.current.values.name).toBe('Shortlist');
    expect(back.result.current.isDirty).toBe(true);
    expect(back.result.current.isSaving).toBe(false);
  });

  it('does not let a switch turned on and off again mask a later change elsewhere', () => {
    const { result, rerender } = renderDraft();

    act(() => result.current.editRules({ proposals: { edit: true } }));
    act(() =>
      result.current.editRules({ proposals: { defaults: { hidden: true } } }),
    );
    act(() =>
      result.current.editRules({
        proposals: { defaults: { hidden: undefined } },
      }),
    );
    rerender({
      phase: {
        ...review,
        rules: {
          ...review.rules,
          proposals: { submit: false, defaults: { hidden: true } },
        },
      },
      canEdit: true,
    });

    expect(result.current.values.rules.proposals?.defaults).toEqual({
      hidden: true,
    });
  });

  it('keeps a rule removed during a save, and counts it as unsent', async () => {
    const saved = {
      ...review,
      rules: { reviews: { submit: true, openReviews: true } },
    };
    const { result, rerender } = renderDraft(saved);

    act(() => result.current.editRules({ reviews: { allowRevisions: false } }));
    act(() => result.current.save());
    act(() =>
      result.current.editRules({ reviews: { openReviews: undefined } }),
    );
    expect(result.current.hasUnsentChanges).toBe(true);

    rerender({
      phase: {
        ...saved,
        rules: {
          reviews: { submit: true, openReviews: true, allowRevisions: false },
        },
      },
      canEdit: true,
    });
    await act(async () => mutation.calls[0]?.succeed());

    expect(result.current.values.rules.reviews?.openReviews).toBeUndefined();
    expect(result.current.isDirty).toBe(true);
  });

  it('spends a sent removal, so the rule turned back on elsewhere shows', async () => {
    const saved = {
      ...review,
      rules: { reviews: { submit: true, openReviews: true } },
    };
    const { result, rerender } = renderDraft(saved);

    act(() =>
      result.current.editRules({ reviews: { openReviews: undefined } }),
    );
    act(() => result.current.save());
    act(() => result.current.editRules({ reviews: { allowRevisions: false } }));
    await act(async () => mutation.calls[0]?.succeed());
    rerender({ phase: saved, canEdit: true });

    expect(result.current.values.rules.reviews).toEqual({
      submit: true,
      openReviews: true,
      allowRevisions: false,
    });
  });

  it('keeps a sent rule changed again during the save', async () => {
    const { result, rerender } = renderDraft();

    act(() => result.current.editRules({ reviews: { openReviews: true } }));
    act(() => result.current.save());
    act(() => result.current.editRules({ reviews: { openReviews: false } }));
    await act(async () => mutation.calls[0]?.succeed());
    rerender({
      phase: {
        ...review,
        rules: {
          ...review.rules,
          reviews: { submit: true, openReviews: true },
        },
      },
      canEdit: true,
    });

    expect(result.current.values.rules.reviews?.openReviews).toBe(false);
    expect(result.current.isDirty).toBe(true);
  });

  it('spends sent proposal defaults, so a later change elsewhere shows', async () => {
    const { result, rerender } = renderDraft();

    act(() =>
      result.current.editRules({ proposals: { defaults: { hidden: true } } }),
    );
    act(() => result.current.save());
    act(() => result.current.editRules({ reviews: { allowRevisions: false } }));
    await act(async () => mutation.calls[0]?.succeed());
    rerender({
      phase: {
        ...review,
        rules: {
          ...review.rules,
          proposals: { submit: false, defaults: { hidden: false } },
        },
      },
      canEdit: true,
    });

    expect(result.current.values.rules.proposals?.defaults).toEqual({
      hidden: false,
    });
  });

  it('counts an undo made during a save as unsent', () => {
    const { result, rerender } = renderDraft();

    act(() => result.current.setName('Shortlist'));
    act(() => result.current.save());
    mutation.isPending = true;
    rerender({ phase: review, canEdit: true });
    act(() => result.current.setName('Review'));

    expect(result.current.hasUnsentChanges).toBe(true);
  });

  it('keeps a failed save’s edits as unsent', async () => {
    const { result, rerender } = renderDraft();

    act(() => result.current.setName('Shortlist'));
    act(() => result.current.save());
    mutation.isPending = true;
    rerender({ phase: review, canEdit: true });
    mutation.isPending = false;
    await act(async () => mutation.calls[0]?.fail());

    expect(mutation.calls[0]?.input).toEqual({
      phaseId: 'row-review',
      name: 'Shortlist',
    });
    expect(result.current.values.name).toBe('Shortlist');
    expect(result.current.hasUnsentChanges).toBe(true);
  });

  it('counts only changes made after a save was sent as unsent', () => {
    const { result, rerender } = renderDraft();

    act(() => result.current.setName('Shortlist'));
    act(() => result.current.save());
    mutation.isPending = true;
    rerender({ phase: review, canEdit: true });
    expect(result.current.hasUnsentChanges).toBe(false);

    act(() => result.current.setName('Final shortlist'));
    expect(result.current.hasUnsentChanges).toBe(true);
  });

  it('keeps a field edited after the save was sent, and drops the saved one', async () => {
    const { result, rerender } = renderDraft();

    act(() => result.current.setName('Shortlist'));
    act(() => result.current.save());
    mutation.isPending = true;
    const window = {
      startDate: review.startDate,
      endDate: '2026-03-27T00:00:00.000Z',
    };
    act(() => result.current.setWindow(window));
    mutation.isPending = false;
    rerender({ phase: { ...review, name: 'Shortlist' }, canEdit: true });
    await act(async () => mutation.calls[0]?.succeed());

    expect(result.current.values.name).toBe('Shortlist');
    expect(result.current.values.window).toEqual(window);
    expect(result.current.isDirty).toBe(true);
  });

  it('shows and sends nothing while the phase is locked', () => {
    const { result } = renderDraft(review, false);

    act(() => result.current.setName('Shortlist'));
    act(() => result.current.save());

    expect(result.current.values.name).toBe('Review');
    expect(result.current.isDirty).toBe(false);
    expect(mutation.calls).toEqual([]);
  });

  it('seeds the rubric from the review form the server falls back to, and sends an edit as a new review form', () => {
    const processRubric = addCriterion(
      createEmptyReviewFormSchema(),
      'clarity',
      'scored',
      'Clarity',
    );
    savedForms.review = { id: null, schema: processRubric };
    const { result } = renderDraft();

    expect(result.current.values.rubric).toEqual(processRubric);

    act(() =>
      result.current.editRubric((rubric) =>
        updateCriterionLabel(rubric, 'clarity', 'Is it clear?'),
      ),
    );
    act(() => result.current.save());

    expect(mutation.calls.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          formSchemas: [
            {
              type: 'review',
              schema: updateCriterionLabel(
                processRubric,
                'clarity',
                'Is it clear?',
              ),
            },
          ],
        },
      },
    ]);
  });

  it('sends an edited rubric with the id of the phase’s review form', () => {
    const phaseRubric = addCriterion(
      createEmptyReviewFormSchema(),
      'clarity',
      'scored',
      'Is the plan clear?',
    );
    savedForms.review = { id: 'rubric-1', schema: phaseRubric };
    const { result } = renderDraft();

    expect(result.current.values.rubric).toEqual(phaseRubric);
    expect(result.current.isDirty).toBe(false);

    act(() =>
      result.current.editRubric((rubric) =>
        updateCriterionLabel(rubric, 'clarity', 'Is it clear?'),
      ),
    );
    act(() => result.current.save());

    expect(mutation.calls.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          formSchemas: [
            {
              type: 'review',
              id: 'rubric-1',
              schema: updateCriterionLabel(
                phaseRubric,
                'clarity',
                'Is it clear?',
              ),
            },
          ],
        },
      },
    ]);
  });

  it('starts from an empty rubric when the phase has no review form', () => {
    const { result } = renderDraft();

    expect(result.current.values.rubric).toEqual(createEmptyReviewFormSchema());
  });

  it('sends a rubric edit and a rules edit in one data object', () => {
    const { result } = renderDraft();

    act(() =>
      result.current.editRubric((rubric) =>
        addCriterion(rubric, 'clarity', 'yes_no', 'Clarity'),
      ),
    );
    act(() => result.current.editRules({ reviews: { allowRevisions: true } }));
    act(() => result.current.save());

    expect(mutation.calls.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          rulesPatch: { reviews: { allowRevisions: true } },
          formSchemas: [
            {
              type: 'review',
              schema: addCriterion(
                createEmptyReviewFormSchema(),
                'clarity',
                'yes_no',
                'Clarity',
              ),
            },
          ],
        },
      },
    ]);
  });

  it('sends a proposal form and a rubric in one save, and loads both forms again before the save is spent', async () => {
    const form: ProposalTemplateSchema = {
      type: 'object',
      properties: { title: { type: 'string', 'x-format': 'short-text' } },
      required: ['title'],
    };
    savedForms.proposal = { id: 'form-1', schema: form };
    const { result } = renderDraft();

    act(() => result.current.setForm({ ...form, 'x-field-order': ['title'] }));
    act(() =>
      result.current.editRubric((rubric) =>
        addCriterion(rubric, 'clarity', 'yes_no', 'Clarity'),
      ),
    );
    act(() => result.current.save());

    expect(mutation.calls.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          formSchemas: [
            {
              type: 'proposal',
              id: 'form-1',
              schema: { ...form, 'x-field-order': ['title'] },
            },
            {
              type: 'review',
              schema: addCriterion(
                createEmptyReviewFormSchema(),
                'clarity',
                'yes_no',
                'Clarity',
              ),
            },
          ],
        },
      },
    ]);

    await act(async () => mutation.calls[0]?.succeed());

    expect(invalidateFormSchemas.mock.calls).toEqual([
      [
        { processInstanceId: 'instance-1', phaseId: 'review' },
        { refetchType: 'all' },
      ],
    ]);
  });

  it('reads the proposal form and the rubric from one query of all the phase forms', () => {
    const form: ProposalTemplateSchema = {
      type: 'object',
      properties: { title: { type: 'string', 'x-format': 'short-text' } },
      required: ['title'],
    };
    const rubric = addCriterion(
      createEmptyReviewFormSchema(),
      'clarity',
      'scored',
      'Clarity',
    );
    savedForms.proposal = { id: 'form-1', schema: form };
    savedForms.review = { id: 'rubric-1', schema: rubric };

    const { result } = renderDraft();

    expect(formQueryInputs).not.toEqual([]);
    expect(formQueryInputs).toEqual(
      formQueryInputs.map(() => ({
        processInstanceId: 'instance-1',
        phaseId: 'review',
      })),
    );
    expect(result.current.savedForm).toEqual(form);
    expect(result.current.savedRubric).toEqual(rubric);
  });

  it('is not dirty once a rubric edit is set back', () => {
    const rubric = addCriterion(
      createEmptyReviewFormSchema(),
      'clarity',
      'scored',
      'Clarity',
    );
    savedForms.review = { id: 'rubric-1', schema: rubric };
    const { result } = renderDraft();

    act(() =>
      result.current.editRubric((current) =>
        updateCriterionLabel(current, 'clarity', 'Is it clear?'),
      ),
    );
    expect(result.current.isDirty).toBe(true);

    act(() =>
      result.current.editRubric((current) =>
        updateCriterionLabel(current, 'clarity', 'Clarity'),
      ),
    );
    expect(result.current.isDirty).toBe(false);
  });
});
