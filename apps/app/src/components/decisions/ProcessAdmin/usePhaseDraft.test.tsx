// @vitest-environment jsdom
import type { DecisionPhase } from '@op/api/encoders';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { usePhaseDraft } from './usePhaseDraft';

const { mutation } = vi.hoisted(() => {
  const mutation: {
    isPending: boolean;
    calls: { input: unknown; onSuccess?: () => void }[];
  } = { isPending: false, calls: [] };

  return { mutation };
});

vi.mock('./useSavePhase', () => ({
  useSavePhase: () => ({
    isPending: mutation.isPending,
    mutate: (input: unknown, options?: { onSuccess?: () => void }) => {
      mutation.calls.push({ input, onSuccess: options?.onSuccess });
    },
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
      usePhaseDraft({ slug: 'community-fund', ...props }),
    { initialProps: { phase, canEdit } },
  );

afterEach(() => {
  mutation.isPending = false;
  mutation.calls = [];
});

describe('usePhaseDraft', () => {
  it('sends only the fields that changed, with data fields under data', () => {
    const { result } = renderDraft();

    act(() => result.current.setField('endDate', '2026-03-27T00:00:00.000Z'));
    act(() =>
      result.current.setField('rules', {
        reviews: { submit: true, allowRevisions: true },
        proposals: { submit: false },
      }),
    );
    act(() => result.current.save());

    expect(mutation.calls.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          endDate: '2026-03-27T00:00:00.000Z',
          rules: {
            reviews: { submit: true, allowRevisions: true },
            proposals: { submit: false },
          },
        },
      },
    ]);
  });

  it('treats rules with the same values in another key order as unchanged', () => {
    const { result } = renderDraft();

    act(() =>
      result.current.setField('rules', {
        proposals: { submit: false },
        reviews: { submit: true },
      }),
    );

    expect(result.current.isDirty).toBe(false);
  });

  it('keeps a field edited after the save was sent, and drops the saved one', () => {
    const { result, rerender } = renderDraft();

    act(() => result.current.setField('name', 'Shortlist'));
    act(() => result.current.save());
    mutation.isPending = true;
    act(() => result.current.setField('endDate', '2026-03-27T00:00:00.000Z'));
    mutation.isPending = false;
    rerender({ phase: { ...review, name: 'Shortlist' }, canEdit: true });
    act(() => mutation.calls[0]?.onSuccess?.());

    expect(result.current.values.name).toBe('Shortlist');
    expect(result.current.values.endDate).toBe('2026-03-27T00:00:00.000Z');
    expect(result.current.isDirty).toBe(true);
  });

  it('shows and sends nothing while the phase is locked', () => {
    const { result } = renderDraft(review, false);

    act(() => result.current.setField('name', 'Shortlist'));
    act(() => result.current.save());

    expect(result.current.values.name).toBe('Review');
    expect(result.current.isDirty).toBe(false);
    expect(mutation.calls).toEqual([]);
  });
});
