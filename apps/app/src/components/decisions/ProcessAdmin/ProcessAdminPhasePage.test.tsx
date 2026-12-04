// @vitest-environment jsdom
import type { DecisionPhase } from '@op/api/encoders';
import { rubricTemplateSchema } from '@op/common/client';
import { APP_NAME } from '@op/core';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { AppCalendarLocaleProvider } from '../../../lib/i18n/AppCalendarLocaleProvider';
import en from '../../../lib/i18n/dictionaries/en.json';
import {
  OVERALL_RECOMMENDATION_KEY,
  type RubricTemplateSchema,
  addCriterion,
  createEmptyRubricTemplate,
  enableOverallRecommendation,
  getCriteria,
  getCriterion,
  setRatingMaximum,
  updateScoreLabel,
} from '../rubricTemplate';
import { ProcessAdminPhasePage } from './ProcessAdminPhasePage';
import type { RubricSourceDecision } from './rubricSources';
import { usePhaseDraftStore } from './usePhaseDraft';
import { usePhaseInviteesStore } from './usePhaseInvitees';

interface SaveHook {
  onError?: (error: Error) => void;
}

interface Save {
  input: unknown;
  onSuccess: () => void;
  onFailure: () => void;
}

const { query, toast, logger, navigation, posthog } = vi.hoisted(() => {
  const query: {
    phases: DecisionPhase[];
    status: string;
    currentStateId: string | null;
    config:
      | {
          reviewsAllowRevisions?: boolean;
          reviewsPolicy?: 'full_coverage' | 'single_reviewer' | 'none';
        }
      | undefined;
    rubricTemplate: RubricTemplateSchema | undefined;
    error: Error | null;
    pending: boolean;
    submittedCounts: number[];
    saveHook: SaveHook;
    saves: Save[];
    searchResults: {
      results: { id: string; name: string; user: { email: string } }[];
    }[];
    decisions: RubricSourceDecision[];
  } = {
    phases: [],
    status: 'draft',
    currentStateId: null,
    config: undefined,
    rubricTemplate: undefined,
    error: null,
    pending: false,
    submittedCounts: [],
    saveHook: {},
    saves: [],
    searchResults: [],
    decisions: [],
  };

  return {
    query,
    toast: { success: vi.fn(), error: vi.fn() },
    logger: { error: vi.fn() },
    navigation: { push: vi.fn() },
    posthog: { capture: vi.fn() },
  };
});

type AssignmentsData = {
  reviewers: { submittedCount: number }[];
  eligibleReviewers: never[];
  proposals: never[];
};

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({}),
    profile: {
      search: {
        useQuery: () => ({
          data: query.searchResults,
          isFetching: false,
          isError: false,
        }),
      },
    },
    decision: {
      getDecisionBySlug: {
        useSuspenseQuery: () => {
          if (query.error) {
            throw query.error;
          }
          return [
            {
              name: 'Community Fund',
              processInstance: {
                id: 'instance-1',
                phases: query.phases,
                status: query.status,
                currentStateId: query.currentStateId,
                instanceData: {
                  config: query.config,
                  rubricTemplate: query.rubricTemplate,
                },
              },
            },
          ];
        },
      },
      listDecisionProfiles: {
        useSuspenseQuery: () => [{ items: query.decisions }],
      },
      listPhaseReviewAssignments: {
        useSuspenseQuery: (
          _input: unknown,
          options?: { select: (data: AssignmentsData) => unknown },
        ) => {
          const data: AssignmentsData = {
            reviewers: query.submittedCounts.map((submittedCount) => ({
              submittedCount,
            })),
            eligibleReviewers: [],
            proposals: [],
          };
          return [options ? options.select(data) : data];
        },
      },
      updatePhase: {
        useMutation: (hook: SaveHook) => {
          query.saveHook = hook;
          return {
            isPending: query.pending,
            mutateAsync: (input: unknown) =>
              new Promise<void>((resolve, reject) => {
                query.saves.push({
                  input,
                  onSuccess: () => resolve(),
                  onFailure: () => reject(new Error('save failed')),
                });
              }),
          };
        },
      },
    },
  },
}));
vi.mock('@op/sense/Toast', () => ({ toast }));
vi.mock('@op/logging/client', () => ({ logger }));
vi.mock('posthog-js/react', () => ({ usePostHog: () => posthog }));

// The i18n Link prefetches through the app router, which a unit test has none of.
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useRouter: () => ({
    prefetch: () => {},
    push: navigation.push,
    refresh: () => {},
  }),
  usePathname: () => '/',
}));
vi.mock('@/hooks/useForesight', () => ({
  useForesight: () => ({ elementRef: { current: null } }),
}));

const SLUG = 'community-fund';

const review = {
  id: 'row-review',
  slug: 'a1b2c3d4',
  phaseId: 'review',
  name: 'Review',
  rules: { reviews: { submit: true } },
  startDate: '2026-03-01T12:00:00.000Z',
  endDate: '2026-03-20T12:00:00.000Z',
};

const page = (phaseSlug: string) => (
  <NextIntlClientProvider locale="en" messages={en}>
    <AppCalendarLocaleProvider locale="en">
      <ProcessAdminPhasePage slug={SLUG} phaseSlug={phaseSlug} />
    </AppCalendarLocaleProvider>
  </NextIntlClientProvider>
);

const renderPage = (phaseSlug: string) => render(page(phaseSlug));

afterEach(() => {
  cleanup();
  usePhaseDraftStore.setState({ drafts: {}, sent: {} });
  usePhaseInviteesStore.setState({ phases: {} });
  query.phases = [];
  query.status = 'draft';
  query.currentStateId = null;
  query.config = undefined;
  query.rubricTemplate = undefined;
  query.error = null;
  query.pending = false;
  query.submittedCounts = [];
  query.saves = [];
  query.searchResults = [];
  query.decisions = [];
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

const rename = (from: string, to: string) => {
  fireEvent.click(screen.getByRole('button', { name: `Edit ${from}` }));
  const field = screen.getByRole('textbox', { name: 'Phase name' });
  fireEvent.change(field, { target: { value: to } });
  fireEvent.keyDown(field, { key: 'Enter' });
};

const heading = () => screen.getByRole('heading', { level: 1 }).textContent;

const saveButton = () => screen.getByRole('button', { name: 'Save' });

type Rerender = ReturnType<typeof renderPage>['rerender'];

const startSave = (rerender: Rerender) => {
  fireEvent.click(saveButton());
  query.pending = true;
  rerender(page('a1b2c3d4'));
};

/** Lands the latest save with the given name, or fails it when no name is given. */
const settle = async (rerender: Rerender, savedName?: string) => {
  query.pending = false;
  if (savedName !== undefined) {
    query.phases = [{ ...review, name: savedName }];
  }
  // As in the app: the saved data reaches the page before the save resolves.
  rerender(page('a1b2c3d4'));
  const latest = query.saves.at(-1);
  await act(async () =>
    savedName === undefined ? latest?.onFailure() : latest?.onSuccess(),
  );
  rerender(page('a1b2c3d4'));
};

const vote = {
  ...review,
  id: 'row-vote',
  slug: 'e5f6a7b8',
  phaseId: 'vote',
  name: 'Vote',
  rules: { voting: { submit: true } },
};

const results = {
  ...review,
  id: 'row-results',
  slug: 'f0e1d2c3',
  phaseId: 'results',
  name: 'Results',
  rules: {},
  startDate: '2026-04-02T12:00:00.000Z',
  endDate: undefined,
};

const resultsOption = (name: RegExp) => screen.getByRole('radio', { name });

const clarityRubric = addCriterion(
  addCriterion(createEmptyRubricTemplate(), 'clarity', 'scored', 'Clarity'),
  'impact',
  'yes_no',
  'Impact',
);

const withRecommendation = enableOverallRecommendation(
  clarityRubric,
  'Overall Recommendation',
);

const savedRubric = () =>
  rubricTemplateSchema.parse(
    z
      .object({ data: z.object({ rubricTemplate: z.unknown() }) })
      .parse(query.saves.at(-1)?.input).data.rubricTemplate,
  );

describe('ProcessAdminPhasePage', () => {
  it('shows the phase named in the URL with its kind and dates', () => {
    query.phases = [
      {
        ...review,
        slug: 'other',
        name: 'Submit',
        rules: { proposals: { submit: true } },
        endDate: '2026-02-27T12:00:00.000Z',
      },
      review,
    ];
    renderPage('a1b2c3d4');

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Review',
    );
    expect(screen.getByText('Review phase')).toBeTruthy();
    expect(screen.getByText('Review period')).toBeTruthy();
    expect(screen.getByText(/^Mar \d+\s–\s\d+, 2026$/)).toBeTruthy();
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === 'SPAN' &&
          element.textContent === 'End of “Submit”: Feb 27.',
      ),
    ).toBeTruthy();
  });

  it('leaves the dates out when the phase has none', () => {
    query.phases = [{ ...review, startDate: undefined, endDate: undefined }];
    renderPage('a1b2c3d4');

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Review',
    );
    expect(screen.getByText('No dates yet')).toBeTruthy();
    expect(screen.queryByText(/Mar/)).toBeNull();
  });

  it('gives a results phase its own labels, its window and how the two days are used', () => {
    const results = {
      ...review,
      id: 'row-results',
      slug: 'f0e1d2c3',
      phaseId: 'results',
      name: 'Results',
      rules: {},
      startDate: '2026-04-02T12:00:00.000Z',
      endDate: undefined,
    };
    query.phases = [{ ...review, endDate: undefined }, results];
    renderPage('f0e1d2c3');

    expect(screen.getByText('Results phase')).toBeTruthy();
    expect(screen.getByText('Results and close')).toBeTruthy();
    expect(screen.getByText(/^Apr \d+, 2026 –$/)).toBeTruthy();
    expect(
      dateButton('Results and close').getAttribute('aria-describedby'),
    ).toBe(
      screen.getByText(
        'Results are shared on the first day. The process closes at the end of the last day.',
      ).id,
    );
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === 'SPAN' &&
          element.textContent === '“Review” has no end date yet.',
      ),
    ).toBeTruthy();
  });

  it('shows a results phase its display choice and saves the one picked', () => {
    query.phases = [review, results];
    renderPage('f0e1d2c3');

    expect(
      resultsOption(/^The full entries/).getAttribute('aria-checked'),
    ).toBe('true');

    fireEvent.click(resultsOption(/^Just the titles/));
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-results',
        data: { rules: { results: { display: 'titles' } } },
      },
    ]);
  });

  it('is clean again once the saved results display is picked back', () => {
    query.phases = [review, results];
    renderPage('f0e1d2c3');

    fireEvent.click(resultsOption(/^Just the titles/));
    expect(saveButton().hasAttribute('disabled')).toBe(false);

    fireEvent.click(resultsOption(/^The full entries/));
    expect(saveButton().hasAttribute('disabled')).toBe(true);
  });

  it('locks the results display of a phase the live process has left', () => {
    query.status = 'published';
    query.currentStateId = 'later';
    query.phases = [review, results, { ...vote, phaseId: 'later' }];
    renderPage('f0e1d2c3');

    const titles = resultsOption(/^Just the titles/);
    expect(titles.getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(titles);

    expect(titles.getAttribute('aria-checked')).toBe('false');
    expect(
      screen.getByRole('button', { name: 'Update' }).hasAttribute('disabled'),
    ).toBe(true);
    expect(query.saves).toEqual([]);
  });

  it('shows a saved results display as picked', () => {
    query.phases = [
      review,
      { ...results, rules: { results: { display: 'titles' } } },
    ];
    renderPage('f0e1d2c3');

    expect(resultsOption(/^Just the titles/).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(saveButton().hasAttribute('disabled')).toBe(true);
  });

  it('shows the setup of other phases as still to come', () => {
    query.phases = [review, vote];
    renderPage('e5f6a7b8');

    expect(screen.getByText('How voting works')).toBeTruthy();
    expect(screen.getByText('Not ready to set up yet')).toBeTruthy();
    expect(screen.queryAllByRole('radio')).toEqual([]);
  });

  it('says nothing about an earlier phase on the first one', () => {
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    expect(screen.getByText('Review period')).toBeTruthy();
    expect(screen.queryByText(/^End of/)).toBeNull();
  });

  it('links back to the process admin page', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    expect(
      screen.getByRole('link', { name: 'Back' }).getAttribute('href'),
    ).toBe(`/en/decisions/${SLUG}/manage`);
  });

  it('names the tab after the phase and the decision, kept current on refetch', () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    expect(document.title).toBe(
      `\u2068Review\u2069 · \u2068Community Fund\u2069 | ${APP_NAME}`,
    );

    query.phases = [{ ...review, name: 'Shortlist' }];
    rerender(page('a1b2c3d4'));

    expect(document.title).toBe(
      `\u2068Shortlist\u2069 · \u2068Community Fund\u2069 | ${APP_NAME}`,
    );
  });

  it('says the phase no longer exists when a refetch has removed it', () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    expect(screen.getByRole('status').textContent).toBe('');

    query.phases = [{ ...review, slug: 'other', name: 'Submit' }];
    rerender(page('a1b2c3d4'));

    expect(screen.getByRole('status').textContent).toBe(
      'This phase no longer exists',
    );
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    expect(screen.queryByText('Submit')).toBeNull();
    expect(screen.getByRole('link', { name: 'Back' })).toBeTruthy();
  });

  it('says the phase failed to load and keeps the way back', () => {
    query.error = new Error('load failed');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderPage('a1b2c3d4');

    expect(screen.getByText("Couldn't load this phase")).toBeTruthy();
    expect(screen.queryByText("Couldn't load the overview")).toBeNull();
    expect(screen.getByRole('link', { name: 'Back' })).toBeTruthy();
  });

  it('saves a renamed phase from the header, then settles', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    const save = screen.getByRole('button', { name: 'Save' });
    expect(save.hasAttribute('disabled')).toBe(true);

    rename('Review', 'Shortlisting');
    expect(heading()).toBe('Shortlisting');
    expect(save.hasAttribute('disabled')).toBe(false);

    fireEvent.click(save);
    expect(query.saves.map((call) => call.input)).toEqual([
      { phaseId: 'row-review', name: 'Shortlisting' },
    ]);

    await settle(rerender, 'Shortlisting');

    expect(heading()).toBe('Shortlisting');
    expect(save.hasAttribute('disabled')).toBe(true);
  });

  it('keeps a rename made while an earlier save was in flight', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    startSave(rerender);
    rename('Shortlisting', 'Final shortlist');
    await settle(rerender, 'Shortlisting');
    await act(async () => query.saves[0]?.onSuccess());

    expect(heading()).toBe('Final shortlist');
    expect(saveButton().hasAttribute('disabled')).toBe(false);
  });

  it('keeps the rename and says so when the save fails', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    startSave(rerender);
    act(() => query.saveHook.onError?.(new Error('save failed')));
    await settle(rerender);

    expect(toast.error).toHaveBeenCalledWith('Your change was not saved.');
    expect(logger.error).toHaveBeenCalled();
    expect(heading()).toBe('Shortlisting');
    expect(saveButton().hasAttribute('disabled')).toBe(false);
  });

  it('keeps a rename made while a failing save was in flight', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    startSave(rerender);
    rename('Shortlisting', 'Final shortlist');
    await settle(rerender);

    expect(heading()).toBe('Final shortlist');
    expect(saveButton().hasAttribute('disabled')).toBe(false);
  });

  it('drops a rename that is undone, so a later rename elsewhere shows', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    rename('Shortlisting', 'Review');
    expect(saveButton().hasAttribute('disabled')).toBe(true);

    await settle(rerender, 'Panel review');

    expect(heading()).toBe('Panel review');
    expect(saveButton().hasAttribute('disabled')).toBe(true);
  });

  it('drops an unsaved rename once someone else saves it, so their next rename shows', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    await settle(rerender, 'Shortlisting');
    await settle(rerender, 'Panel review');

    expect(heading()).toBe('Panel review');
    expect(saveButton().hasAttribute('disabled')).toBe(true);
  });

  it('keeps a rename undone while its save was in flight', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    startSave(rerender);
    rename('Shortlisting', 'Review');
    await settle(rerender, 'Shortlisting');
    await act(async () => query.saves[0]?.onSuccess());

    expect(heading()).toBe('Review');
    expect(saveButton().hasAttribute('disabled')).toBe(false);
  });

  it('drops a rename undone during a save that fails, so a later rename elsewhere shows', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    startSave(rerender);
    rename('Shortlisting', 'Review');
    await settle(rerender);
    await settle(rerender, 'Panel review');

    expect(heading()).toBe('Panel review');
    expect(saveButton().hasAttribute('disabled')).toBe(true);
  });

  it('keeps an old name typed during a failing save after a rename elsewhere', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    startSave(rerender);
    query.phases = [{ ...review, name: 'Panel review' }];
    rerender(page('a1b2c3d4'));
    rename('Shortlisting', 'Review');
    await settle(rerender);

    expect(heading()).toBe('Review');
    expect(saveButton().hasAttribute('disabled')).toBe(false);
  });

  it('drops a name typed during a failing save once it matches a rename elsewhere', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    startSave(rerender);
    query.phases = [{ ...review, name: 'Panel review' }];
    rerender(page('a1b2c3d4'));
    rename('Shortlisting', 'Panel review');
    await settle(rerender);
    await settle(rerender, 'Final review');

    expect(heading()).toBe('Final review');
    expect(saveButton().hasAttribute('disabled')).toBe(true);
  });

  it('drops a saved rename once a newer rename elsewhere lands during the save', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    startSave(rerender);
    query.phases = [{ ...review, name: 'Panel review' }];
    rerender(page('a1b2c3d4'));
    await settle(rerender, 'Panel review');
    await act(async () => query.saves[0]?.onSuccess());

    expect(heading()).toBe('Panel review');
    expect(saveButton().hasAttribute('disabled')).toBe(true);
  });

  it('shows the saved name once an unsaved rename gets locked', () => {
    query.status = 'published';
    query.currentStateId = 'review';
    query.phases = [review, vote];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    expect(heading()).toBe('Shortlisting');

    query.currentStateId = 'vote';
    rerender(page('a1b2c3d4'));

    expect(heading()).toBe('Review');
    expect(
      screen.getByRole('button', { name: 'Update' }).hasAttribute('disabled'),
    ).toBe(true);
  });

  it('drops an unsaved rename once the phase locks, so it cannot return on unlock', () => {
    query.status = 'published';
    query.currentStateId = 'review';
    query.phases = [review, vote];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    query.currentStateId = 'vote';
    rerender(page('a1b2c3d4'));
    query.currentStateId = 'review';
    query.phases = [{ ...review, name: 'Panel review' }, vote];
    rerender(page('a1b2c3d4'));

    expect(heading()).toBe('Panel review');
    expect(
      screen.getByRole('button', { name: 'Update' }).hasAttribute('disabled'),
    ).toBe(true);
  });

  it('locks the name of a phase the live process has left', () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    expect(heading()).toBe('Review');
    expect(screen.queryByRole('button', { name: 'Edit Review' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Update' }).hasAttribute('disabled'),
    ).toBe(true);
  });

  it('locks every phase when the live current phase matches none', () => {
    query.status = 'published';
    query.currentStateId = 'gone';
    query.phases = [review, vote];
    renderPage('e5f6a7b8');

    expect(screen.queryByRole('button', { name: 'Edit Vote' })).toBeNull();
  });

  it.each([
    ['the current phase of a live process', 'published', 'review', 'a1b2c3d4'],
    ['a later phase of a live process', 'published', 'review', 'e5f6a7b8'],
    ['a live process with no current phase', 'published', null, 'a1b2c3d4'],
    ['an earlier phase of a draft', 'draft', 'vote', 'a1b2c3d4'],
  ])('keeps %s editable', (_, status, currentStateId, phaseSlug) => {
    query.status = status;
    query.currentStateId = currentStateId;
    query.phases = [review, vote];
    renderPage(phaseSlug);

    expect(
      screen.getByRole('button', { name: /^Edit (Review|Vote)$/ }),
    ).toBeTruthy();
  });

  it('saves through Update on a live process', () => {
    query.status = 'published';
    query.currentStateId = 'review';
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));

    expect(query.saves.map((call) => call.input)).toEqual([
      { phaseId: 'row-review', name: 'Shortlisting' },
    ]);
  });

  it('cannot rename a phase that has no row yet', () => {
    query.phases = [{ ...review, id: null }];
    renderPage('a1b2c3d4');

    expect(heading()).toBe('Review');
    expect(screen.queryByRole('button', { name: 'Edit Review' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Save' }).hasAttribute('disabled'),
    ).toBe(true);
  });

  it('says a phase has unsaved changes, and that it is saving', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');
    const note = () => document.querySelector('[aria-live="polite"]');

    expect(note()?.textContent).toBe('');

    rename('Review', 'Shortlisting');
    expect(note()?.textContent).toBe('Unsaved changes');

    startSave(rerender);
    expect(note()?.textContent).toBe('Saving…');

    await settle(rerender, 'Shortlisting');
    expect(note()?.textContent).toBe('');
  });

  it('asks before Back throws away unsaved changes', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    fireEvent.click(screen.getByRole('link', { name: 'Back' }));

    expect(screen.getByRole('alertdialog').textContent).toContain(
      'Discard your changes?',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(heading()).toBe('Shortlisting');
    expect(navigation.push).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('link', { name: 'Back' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(navigation.push).toHaveBeenCalledWith(
      expect.stringContaining('/decisions/community-fund/manage'),
    );
  });

  it('lets Back open in a new tab without asking', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    fireEvent.click(screen.getByRole('link', { name: 'Back' }), {
      metaKey: true,
    });

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(heading()).toBe('Shortlisting');
    expect(navigation.push).not.toHaveBeenCalled();
  });

  it('keeps unsaved changes when the page is left another way, such as browser Back', () => {
    query.phases = [review];
    const { unmount } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    unmount();
    renderPage('a1b2c3d4');

    expect(heading()).toBe('Shortlisting');
    expect(saveButton().hasAttribute('disabled')).toBe(false);
  });

  it('forgets the changes it was told to discard', () => {
    query.phases = [review];
    const { unmount } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    fireEvent.click(screen.getByRole('link', { name: 'Back' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    unmount();
    renderPage('a1b2c3d4');

    expect(heading()).toBe('Review');
  });

  it('goes Back without asking when nothing is unsaved', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('link', { name: 'Back' }));

    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('goes Back without asking while the only changes are being saved', () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    startSave(rerender);
    fireEvent.click(screen.getByRole('link', { name: 'Back' }));

    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it.each(['UTC', 'America/Los_Angeles', 'Pacific/Kiritimati'])(
    'saves a picked window from the start of its first day to the end of its last, in %s',
    (zone) => {
      vi.stubEnv('TZ', zone);
      query.phases = [review];
      renderPage('a1b2c3d4');

      fireEvent.click(dateButton('Review period'));
      fireEvent.click(day('2026-03-04'));
      fireEvent.click(day('2026-03-12'));
      fireEvent.click(saveButton());

      expect(query.saves.map((call) => call.input)).toEqual([
        {
          phaseId: 'row-review',
          data: {
            startDate: '2026-03-04T00:00:00.000Z',
            endDate: '2026-03-12T23:59:59.999Z',
          },
        },
      ]);
    },
  );

  it.each(['America/Los_Angeles', 'Pacific/Kiritimati'])(
    'keeps the previous phase’s last day out of reach, in %s',
    (zone) => {
      vi.stubEnv('TZ', zone);
      query.phases = [
        {
          ...review,
          startDate: '2026-04-01T00:00:00.000Z',
          endDate: '2026-04-20T23:59:59.999Z',
        },
        { ...vote, startDate: undefined, endDate: undefined },
      ];
      renderPage('e5f6a7b8');

      fireEvent.click(dateButton('Voting window'));

      expect(day('2026-04-20').hasAttribute('disabled')).toBe(true);
      expect(day('2026-04-21').hasAttribute('disabled')).toBe(false);
    },
  );

  it('names the date picker after its card', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(dateButton('Review period'));

    expect(screen.getByRole('dialog', { name: 'Review period' })).toBeTruthy();
  });

  it('takes the window in either click order', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(dateButton('Review period'));
    fireEvent.click(day('2026-03-12'));
    fireEvent.click(day('2026-03-04'));

    expect(dateButton('Review period').textContent).toMatch(
      /^Mar 4\s–\s12, 2026$/,
    );
  });

  it('keeps earlier windows out of reach and opens on the day after them', () => {
    query.phases = [
      {
        ...review,
        startDate: '2026-04-01T00:00:00.000Z',
        endDate: '2026-04-20T00:00:00.000Z',
      },
      { ...vote, startDate: undefined, endDate: undefined },
    ];
    renderPage('e5f6a7b8');

    fireEvent.click(dateButton('Voting window'));

    expect(day('2026-04-10').hasAttribute('disabled')).toBe(true);
    expect(day('2026-04-21').hasAttribute('disabled')).toBe(false);
    expect(screen.getAllByRole('grid')[0]?.getAttribute('aria-label')).toBe(
      'April 2026',
    );
  });

  it('keeps every day up to the previous phase’s end out of reach', () => {
    query.phases = [
      {
        ...review,
        startDate: '2026-04-10T00:00:00.000Z',
        endDate: '2026-04-15T00:00:00.000Z',
      },
      { ...vote, startDate: undefined, endDate: undefined },
    ];
    renderPage('e5f6a7b8');

    fireEvent.click(dateButton('Voting window'));

    expect(day('2026-04-05').hasAttribute('disabled')).toBe(true);
    expect(day('2026-04-15').hasAttribute('disabled')).toBe(true);
    expect(day('2026-04-16').hasAttribute('disabled')).toBe(false);
  });

  it('bounds the window at the latest end among all earlier phases', () => {
    query.phases = [
      {
        ...review,
        id: 'row-collect',
        slug: '0a1b2c3d',
        phaseId: 'collect',
        name: 'Collect',
        startDate: '2026-04-01T00:00:00.000Z',
        endDate: '2026-04-20T00:00:00.000Z',
      },
      {
        ...review,
        startDate: '2026-04-05T00:00:00.000Z',
        endDate: '2026-04-10T00:00:00.000Z',
      },
      { ...vote, startDate: undefined, endDate: undefined },
    ];
    renderPage('e5f6a7b8');

    fireEvent.click(dateButton('Voting window'));

    expect(day('2026-04-20').hasAttribute('disabled')).toBe(true);
    expect(day('2026-04-21').hasAttribute('disabled')).toBe(false);
  });

  it('bounds the window at the start of an earlier phase that has no end', () => {
    query.phases = [
      { ...review, startDate: '2026-04-12T00:00:00.000Z', endDate: undefined },
      { ...vote, startDate: undefined, endDate: undefined },
    ];
    renderPage('e5f6a7b8');

    fireEvent.click(dateButton('Voting window'));

    expect(day('2026-04-12').hasAttribute('disabled')).toBe(true);
    expect(day('2026-04-13').hasAttribute('disabled')).toBe(false);
  });

  it('bounds a results window at the previous phase’s end, and takes the picked days again', () => {
    query.phases = [
      {
        ...review,
        startDate: '2026-04-01T00:00:00.000Z',
        endDate: '2026-04-20T00:00:00.000Z',
      },
      {
        ...review,
        id: 'row-results',
        slug: 'f0e1d2c3',
        phaseId: 'results',
        name: 'Results',
        rules: {},
        startDate: '2026-04-25T00:00:00.000Z',
        endDate: '2026-04-30T23:59:59.999Z',
      },
    ];
    renderPage('f0e1d2c3');

    fireEvent.click(dateButton('Results and close'));
    expect(day('2026-04-20').hasAttribute('disabled')).toBe(true);
    expect(day('2026-04-21').hasAttribute('disabled')).toBe(false);

    fireEvent.click(day('2026-04-25'));
    fireEvent.click(day('2026-04-30'));
    expect(screen.queryByRole('grid')).toBeNull();
    expect(saveButton().hasAttribute('disabled')).toBe(true);
  });

  it('leaves every day open on the first phase', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(dateButton('Review period'));

    expect(day('2026-03-01').hasAttribute('disabled')).toBe(false);
  });

  it('stores both ends as whole days when only the end changes', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(dateButton('Review period'));
    fireEvent.click(day('2026-03-01'));
    fireEvent.click(day('2026-03-25'));
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          startDate: '2026-03-01T00:00:00.000Z',
          endDate: '2026-03-25T23:59:59.999Z',
        },
      },
    ]);
  });

  it.each([
    ['in order', '2026-03-01', '2026-03-20'],
    ['in reverse order', '2026-03-20', '2026-03-01'],
  ])(
    'keeps the stored times when the same days are picked again %s',
    (_order, first, second) => {
      query.phases = [review];
      renderPage('a1b2c3d4');

      fireEvent.click(dateButton('Review period'));
      fireEvent.click(day(first));
      fireEvent.click(day(second));

      expect(saveButton().hasAttribute('disabled')).toBe(true);
    },
  );

  it('restores the stored times when an edited window is set back to the saved days', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(dateButton('Review period'));
    fireEvent.click(day('2026-03-01'));
    fireEvent.click(day('2026-03-12'));
    expect(saveButton().hasAttribute('disabled')).toBe(false);

    fireEvent.click(dateButton('Review period'));
    fireEvent.click(day('2026-03-01'));
    fireEvent.click(day('2026-03-20'));

    expect(saveButton().hasAttribute('disabled')).toBe(true);
  });

  it('gives a results phase saved with only its sharing day a closing day', () => {
    query.phases = [
      {
        ...review,
        id: 'row-results',
        slug: 'f0e1d2c3',
        phaseId: 'results',
        name: 'Results',
        rules: {},
        startDate: '2026-04-02T12:00:00.000Z',
        endDate: undefined,
      },
    ];
    renderPage('f0e1d2c3');

    fireEvent.click(dateButton('Results and close'));
    expect(day('2026-04-02').closest('td')?.getAttribute('aria-selected')).toBe(
      'true',
    );
    fireEvent.click(day('2026-04-02'));
    fireEvent.click(day('2026-04-30'));
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-results',
        data: {
          startDate: '2026-04-02T00:00:00.000Z',
          endDate: '2026-04-30T23:59:59.999Z',
        },
      },
    ]);
  });

  it('sets a results phase’s sharing day and closing day', () => {
    const results = {
      ...review,
      id: 'row-results',
      slug: 'f0e1d2c3',
      phaseId: 'results',
      name: 'Results',
      rules: {},
      startDate: '2026-04-02T12:00:00.000Z',
      endDate: undefined,
    };
    query.phases = [results];
    renderPage('f0e1d2c3');

    fireEvent.click(dateButton('Results and close'));
    fireEvent.click(day('2026-04-09'));
    fireEvent.click(day('2026-05-08'));
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-results',
        data: {
          startDate: '2026-04-09T00:00:00.000Z',
          endDate: '2026-05-08T23:59:59.999Z',
        },
      },
    ]);
  });

  it('locks the window of a phase the live process has left', () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    expect(dateButton('Review period').hasAttribute('disabled')).toBe(true);
  });

  it('offers a collecting phase its options and saves the whole rule set', () => {
    query.phases = [
      { ...review, rules: { proposals: { submit: true, edit: true } } },
    ];
    renderPage('a1b2c3d4');

    const editAfter = screen.getByRole('switch', {
      name: 'Edit after submitting',
    });
    expect(editAfter.getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByRole('switch', { name: 'Blind review' })).toBeNull();

    fireEvent.click(
      screen.getByRole('switch', { name: 'Hide proposals by default' }),
    );
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          rules: {
            proposals: { submit: true, edit: true, defaults: { hidden: true } },
          },
        },
      },
    ]);
  });

  it('starts a review phase blind, and opens its reviews once switching it off is confirmed', async () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    const blind = screen.getByRole('switch', { name: 'Blind review' });
    expect(blind.getAttribute('aria-checked')).toBe('true');
    expect(
      screen
        .getByRole('switch', { name: 'Revision requests' })
        .getAttribute('aria-checked'),
    ).toBe('true');

    fireEvent.click(blind);
    fireEvent.click(
      screen.getByRole('button', { name: 'Turn off', hidden: true }),
    );
    expect(blind.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: { rules: { reviews: { submit: true, openReviews: true } } },
      },
    ]);
    expect(posthog.capture).not.toHaveBeenCalled();

    await act(async () => query.saves[0]?.onSuccess());

    expect(posthog.capture).toHaveBeenCalledExactlyOnceWith(
      'open_reviews_toggled',
      expect.objectContaining({
        process_id: 'instance-1',
        phase_id: 'review',
        enabled: true,
      }),
    );
  });

  it('keeps a review phase blind when switching it off is cancelled', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    const blind = screen.getByRole('switch', { name: 'Blind review' });
    fireEvent.click(blind);
    expect(
      screen.getByRole('alertdialog', { name: 'Turn off blind review?' }),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: 'Cancel', hidden: true }),
    );

    expect(blind.getAttribute('aria-checked')).toBe('true');
    expect(saveButton().hasAttribute('disabled')).toBe(true);
  });

  it('reports opening reviews only once a save of it succeeds, not when it fails', async () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('switch', { name: 'Blind review' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Turn off', hidden: true }),
    );
    fireEvent.click(saveButton());
    await act(async () => query.saves[0]?.onFailure());

    expect(posthog.capture).not.toHaveBeenCalled();

    fireEvent.click(saveButton());
    await act(async () => query.saves[1]?.onSuccess());

    expect(posthog.capture).toHaveBeenCalledExactlyOnceWith(
      'open_reviews_toggled',
      expect.objectContaining({ phase_id: 'review', enabled: true }),
    );
  });

  it('reports no open-reviews change when a save leaves reviews as they were', async () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('switch', { name: 'Revision requests' }));
    fireEvent.click(saveButton());
    await act(async () => query.saves[0]?.onSuccess());

    expect(posthog.capture).not.toHaveBeenCalled();
  });

  it('is clean again once a switch is set back', () => {
    query.phases = [{ ...review, rules: { proposals: { submit: true } } }];
    renderPage('a1b2c3d4');

    const hidden = screen.getByRole('switch', {
      name: 'Hide proposals by default',
    });
    fireEvent.click(hidden);
    expect(saveButton().hasAttribute('disabled')).toBe(false);

    fireEvent.click(hidden);
    expect(saveButton().hasAttribute('disabled')).toBe(true);
  });

  it('is clean again once a switch saved as off by the old builder is set back', () => {
    query.phases = [
      { ...review, rules: { proposals: { submit: true, edit: false } } },
    ];
    renderPage('a1b2c3d4');

    const editAfter = screen.getByRole('switch', {
      name: 'Edit after submitting',
    });
    fireEvent.click(editAfter);
    fireEvent.click(editAfter);
    expect(saveButton().hasAttribute('disabled')).toBe(true);
  });

  it.each([
    {
      name: 'Hide proposals by default',
      rules: { proposals: { submit: true, defaults: { hidden: false } } },
      confirms: false,
    },
    {
      name: 'Blind review',
      rules: { reviews: { submit: true, openReviews: false } },
      confirms: true,
    },
  ])(
    'is clean again once $name, saved as an explicit off rule, is set back',
    ({ name, rules, confirms }) => {
      query.phases = [{ ...review, rules }];
      renderPage('a1b2c3d4');

      const option = screen.getByRole('switch', { name });
      fireEvent.click(option);
      if (confirms) {
        fireEvent.click(
          screen.getByRole('button', { name: 'Turn off', hidden: true }),
        );
      }
      fireEvent.click(option);
      expect(saveButton().hasAttribute('disabled')).toBe(true);
    },
  );

  it('is clean again once inherited revision requests are set back', () => {
    query.config = { reviewsAllowRevisions: false };
    query.phases = [review];
    renderPage('a1b2c3d4');

    const revisions = screen.getByRole('switch', { name: 'Revision requests' });
    fireEvent.click(revisions);
    fireEvent.click(revisions);
    expect(saveButton().hasAttribute('disabled')).toBe(true);
  });

  it('removes a collecting option’s rule when it is switched off', () => {
    query.phases = [
      {
        ...review,
        rules: {
          proposals: { submit: true, edit: true, defaults: { hidden: true } },
        },
      },
    ];
    renderPage('a1b2c3d4');

    fireEvent.click(
      screen.getByRole('switch', { name: 'Hide proposals by default' }),
    );
    fireEvent.click(
      screen.getByRole('switch', { name: 'Edit after submitting' }),
    );
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: { rules: { proposals: { submit: true, defaults: {} } } },
      },
    ]);
  });

  it('removes the open-reviews rule when blind review is switched back on', async () => {
    query.phases = [
      { ...review, rules: { reviews: { submit: true, openReviews: true } } },
    ];
    renderPage('a1b2c3d4');

    const blind = screen.getByRole('switch', { name: 'Blind review' });
    expect(blind.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(blind);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    fireEvent.click(saveButton());
    await act(async () => query.saves[0]?.onSuccess());

    expect(query.saves.map((call) => call.input)).toEqual([
      { phaseId: 'row-review', data: { rules: { reviews: { submit: true } } } },
    ]);
    expect(posthog.capture).toHaveBeenCalledExactlyOnceWith(
      'open_reviews_toggled',
      expect.objectContaining({ phase_id: 'review', enabled: false }),
    );
  });

  it('offers a develop phase the collecting options and saves them', () => {
    query.phases = [{ ...review, rules: { proposals: { develop: true } } }];
    renderPage('a1b2c3d4');

    expect(screen.queryByRole('switch', { name: 'Blind review' })).toBeNull();
    fireEvent.click(
      screen.getByRole('switch', { name: 'Hide proposals by default' }),
    );
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          rules: { proposals: { develop: true, defaults: { hidden: true } } },
        },
      },
    ]);
  });

  it('turns on editing after submitting when it was never set', () => {
    query.phases = [{ ...review, rules: { proposals: { submit: true } } }];
    renderPage('a1b2c3d4');

    const editAfter = screen.getByRole('switch', {
      name: 'Edit after submitting',
    });
    expect(editAfter.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(editAfter);
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: { rules: { proposals: { submit: true, edit: true } } },
      },
    ]);
  });

  it.each([
    { role: 'collects', rules: { proposals: { submit: true, review: true } } },
    {
      role: 'develops',
      rules: { proposals: { develop: true }, reviews: { submit: true } },
    },
  ])(
    'offers every option to a legacy phase that $role and reviews',
    ({ rules }) => {
      query.phases = [{ ...review, rules }];
      renderPage('a1b2c3d4');

      expect(screen.getAllByRole('switch')).toHaveLength(5);
      for (const name of [
        'Invite only',
        'Hide proposals by default',
        'Edit after submitting',
        'Blind review',
        'Revision requests',
      ]) {
        expect(screen.getByRole('switch', { name })).toBeTruthy();
      }
    },
  );

  it.each([
    {
      when: 'the phase leaves it unset and the process allows them',
      config: { reviewsAllowRevisions: true },
      reviews: { submit: true },
      isOn: true,
    },
    {
      when: 'the phase turns them off though the process allows them',
      config: { reviewsAllowRevisions: true },
      reviews: { submit: true, allowRevisions: false },
      isOn: false,
    },
    {
      when: 'the phase turns them on though the process does not',
      config: { reviewsAllowRevisions: false },
      reviews: { submit: true, allowRevisions: true },
      isOn: true,
    },
  ])(
    'shows revision requests as $isOn when $when',
    ({ config, reviews, isOn }) => {
      query.config = config;
      query.phases = [{ ...review, rules: { reviews } }];
      renderPage('a1b2c3d4');

      expect(
        screen
          .getByRole('switch', { name: 'Revision requests' })
          .getAttribute('aria-checked'),
      ).toBe(String(isOn));
    },
  );

  it('reads unset revision requests from the process review settings', () => {
    query.config = { reviewsAllowRevisions: false };
    query.phases = [review];
    renderPage('a1b2c3d4');

    const revisions = screen.getByRole('switch', { name: 'Revision requests' });
    expect(revisions.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(revisions);
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: { rules: { reviews: { submit: true, allowRevisions: true } } },
      },
    ]);
  });

  it.each([
    { kind: 'voting', phase: vote },
    {
      kind: 'results',
      phase: { ...vote, phaseId: 'results', name: 'Results', rules: {} },
    },
  ])('offers a $kind phase only the invite-only option', ({ phase }) => {
    query.phases = [phase];
    renderPage('e5f6a7b8');

    expect(screen.getAllByRole('switch')).toHaveLength(1);
    expect(screen.getByRole('switch', { name: 'Invite only' })).toBeTruthy();
  });

  it('locks the options of a phase the live process has left', () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [
      { ...review, rules: { proposals: { submit: true, review: true } } },
      vote,
    ];
    renderPage('a1b2c3d4');

    const options = screen.getAllByRole('switch');
    expect(options).toHaveLength(5);
    for (const option of options) {
      expect(option.hasAttribute('data-disabled')).toBe(true);
      fireEvent.click(option);
    }
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Update' }).hasAttribute('disabled'),
    ).toBe(true);
  });

  it('leaves the options of the current phase open on a live process', () => {
    query.status = 'published';
    query.currentStateId = 'review';
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    for (const option of screen.getAllByRole('switch')) {
      expect(option.hasAttribute('data-disabled')).toBe(false);
    }
  });

  it('saves a review allocation chosen on a review phase with the phase', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(
      screen.getByRole('button', { name: 'Change review allocation' }),
    );
    fireEvent.click(
      screen.getByRole('radio', { name: /^Divide evenly(?! within)/ }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          rules: {
            reviews: {
              submit: true,
              policy: 'single_reviewer',
              scope: 'all',
            },
          },
        },
      },
    ]);
  });

  it('has no review allocation card on a voting phase', () => {
    query.phases = [vote];
    renderPage('e5f6a7b8');

    expect(screen.queryByText('Review allocation')).toBeNull();
  });

  it.each([
    ['published', true],
    ['draft', false],
    ['completed', false],
    ['cancelled', false],
  ])(
    'asks before changing the allocation once reviews are in only while the process is live (%s)',
    (status, asks) => {
      query.status = status;
      query.currentStateId = 'review';
      query.submittedCounts = [1];
      query.phases = [review];
      renderPage('a1b2c3d4');

      fireEvent.click(
        screen.getByRole('button', { name: 'Change review allocation' }),
      );
      fireEvent.click(
        screen.getByRole('radio', { name: /^Divide evenly(?! within)/ }),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));

      expect(
        screen.queryAllByRole('alertdialog', {
          name: 'Reviews have already started',
        }),
      ).toHaveLength(asks ? 1 : 0);
      if (!asks) {
        expect(screen.queryAllByRole('dialog')).toHaveLength(0);
        expect(screen.getByText('Divide evenly')).toBeTruthy();
      }
    },
  );

  it('changes the allocation of a live process’s later review phase without asking', () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.submittedCounts = [1];
    query.phases = [vote, review];
    renderPage('a1b2c3d4');

    fireEvent.click(
      screen.getByRole('button', { name: 'Change review allocation' }),
    );
    fireEvent.click(
      screen.getByRole('radio', { name: /^Divide evenly(?! within)/ }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(screen.queryAllByRole('alertdialog')).toHaveLength(0);
    expect(screen.queryAllByRole('dialog')).toHaveLength(0);
    expect(screen.getByText('Divide evenly')).toBeTruthy();
  });

  it('locks the review allocation of a phase the live process has left', () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    expect(
      screen
        .getByRole('button', { name: 'Change review allocation' })
        .hasAttribute('disabled'),
    ).toBe(true);
  });

  it('lists the reviewers to assign by hand on the current phase set to manual', () => {
    query.status = 'published';
    query.currentStateId = 'review';
    query.phases = [
      { ...review, rules: { reviews: { submit: true, policy: 'none' } } },
      vote,
    ];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('tab', { name: 'Reviewers' }));

    expect(screen.getByText('No reviewers yet')).toBeTruthy();
  });

  it('lists the reviewers when an older decision is set to manual in its process settings', () => {
    query.status = 'published';
    query.currentStateId = 'review';
    query.config = { reviewsPolicy: 'none' };
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('tab', { name: 'Reviewers' }));

    expect(screen.getByText('No reviewers yet')).toBeTruthy();
  });

  it('keeps the reviewers tab on invitees until a switch to manual is saved', () => {
    query.status = 'published';
    query.currentStateId = 'review';
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    fireEvent.click(
      screen.getByRole('button', { name: 'Change review allocation' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Review allocation' });
    fireEvent.click(
      within(dialog).getByRole('radio', { name: /I will manually assign/ }),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Reviewers' }));

    expect(screen.queryByText('No reviewers yet')).toBeNull();
    expect(screen.getByText('Open to anyone with the link')).toBeTruthy();
  });

  it.each<[string, string, string | null, 'none' | undefined]>([
    ['a draft', 'draft', null, 'none'],
    ['a phase not set to manual', 'published', 'review', undefined],
    ['a phase the process has left', 'published', 'vote', 'none'],
    ['a completed process', 'completed', 'review', 'none'],
    ['a cancelled process', 'cancelled', 'review', 'none'],
  ])(
    'keeps the reviewers tab on invitees on %s',
    (_, status, currentStateId, policy) => {
      query.status = status;
      query.currentStateId = currentStateId;
      query.phases = [
        { ...review, rules: { reviews: { submit: true, policy } } },
        vote,
      ];
      renderPage('a1b2c3d4');

      fireEvent.click(screen.getByRole('tab', { name: 'Reviewers' }));

      expect(screen.queryByText('No reviewers yet')).toBeNull();
      expect(screen.getByText('Open to anyone with the link')).toBeTruthy();
    },
  );

  it('says a phase the live process has left is view-only', () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    const notice = screen.getByRole('note');
    expect(within(notice).getByText('This phase is view-only')).toBeTruthy();
  });

  it.each<[string, string, string | null]>([
    ['a draft', 'draft', null],
    ['the current phase', 'published', 'review'],
  ])('says nothing about view-only on %s', (_, status, currentStateId) => {
    query.status = status;
    query.currentStateId = currentStateId;
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    expect(screen.queryByRole('note')).toBeNull();
  });
});

describe('ProcessAdminPhasePage people tab', () => {
  const seedInvitees = (phaseId: string, isInviteOnly = true) => {
    const at = new Date().toISOString();
    usePhaseInviteesStore.setState({
      phases: {
        [`instance-1:${phaseId}`]: {
          isInviteOnly,
          invitees: [
            {
              email: 'ada@example.org',
              name: 'Ada Lovelace',
              status: 'done',
              at,
            },
            {
              email: 'grace@example.org',
              status: 'joined',
              at,
            },
            {
              email: 'alan@example.org',
              status: 'invited',
              at,
            },
          ],
        },
      },
    });
  };

  const peopleTab = (name: string) =>
    screen.getByRole('tab', { name: new RegExp(`^${name}`) });

  const openPeople = (name: string) => fireEvent.click(peopleTab(name));

  const row = (index: number) => {
    const item = screen.getAllByRole('listitem')[index];
    if (!item) {
      throw new Error(`No row ${index}`);
    }
    return within(item);
  };

  it('says a phase is open to anyone until it is made invite only', () => {
    query.phases = [vote];
    renderPage('e5f6a7b8');

    openPeople('Voters');
    expect(screen.getByText('Open to anyone with the link')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Make invite only' }));

    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.textContent).toContain('No one added yet');
    expect(
      screen
        .getByRole('switch', { name: 'Invite only' })
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect(within(peopleTab('Voters')).getByText('0 people')).toBeTruthy();
  });

  it('keeps the make invite only action in the flow after the message', () => {
    query.phases = [vote];
    renderPage('e5f6a7b8');

    openPeople('Voters');
    const note = screen.getByRole('note');
    const message = within(note).getByText(
      'Prefer a closed group? Switch to invite only.',
    );
    const action = within(note).getByRole('button', {
      name: 'Make invite only',
    });
    const slot = action.closest('[data-slot="alert-action"]');

    expect(
      message.compareDocumentPosition(action) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(slot?.classList.contains('absolute')).toBe(false);
    expect(note.className).not.toContain('pe-20');
  });

  it('turns invite only on from the options without unsaved changes', () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [vote];
    renderPage('e5f6a7b8');

    fireEvent.click(screen.getByRole('switch', { name: 'Invite only' }));
    openPeople('Voters');

    expect(screen.getByText('No one invited yet')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Update' }).hasAttribute('disabled'),
    ).toBe(true);
  });

  it('keeps the list when invite only is switched off and on again', () => {
    seedInvitees('vote');
    query.phases = [vote];
    renderPage('e5f6a7b8');

    const inviteOnly = screen.getByRole('switch', { name: 'Invite only' });
    fireEvent.click(inviteOnly);
    fireEvent.click(inviteOnly);
    openPeople('Voters');

    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('shows where each invitee has got to on a live process', () => {
    seedInvitees('vote');
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [vote];
    renderPage('e5f6a7b8');

    openPeople('Voters');
    expect(within(peopleTab('Voters')).getByText('3 people')).toBeTruthy();
    expect(row(0).getByText('Ada Lovelace')).toBeTruthy();
    expect(row(0).getByText('Voted')).toBeTruthy();
    expect(row(1).getByText('grace@example.org')).toBeTruthy();
    expect(row(1).getByText('Joined')).toBeTruthy();
    expect(row(2).getByText('Invited')).toBeTruthy();
  });

  it('calls an invitee added rather than invited while the process is a draft', () => {
    seedInvitees('vote');
    query.phases = [vote];
    renderPage('e5f6a7b8');

    openPeople('Voters');

    expect(row(2).getByText('Added')).toBeTruthy();
  });

  it('locks invite only on a phase the live process has left', () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    expect(
      screen
        .getByRole('switch', { name: 'Invite only' })
        .hasAttribute('data-disabled'),
    ).toBe(true);
    openPeople('Reviewers');
    expect(screen.getByText('Open to anyone with the link')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Make invite only' }),
    ).toBeNull();
  });

  it.each([
    {
      kind: 'collecting',
      phase: { ...review, rules: { proposals: { submit: true } } },
      tab: 'Participants',
      done: 'Submitted',
    },
    {
      kind: 'developing',
      phase: { ...review, rules: { proposals: { develop: true } } },
      tab: 'Participants',
      done: 'Submitted',
    },
    { kind: 'review', phase: review, tab: 'Reviewers', done: 'Reviewed' },
    {
      kind: 'results',
      phase: { ...results, slug: 'a1b2c3d4' },
      tab: 'Participants',
      done: 'Joined',
    },
  ])('names what done means on a $kind phase', ({ phase, tab, done }) => {
    seedInvitees(phase.phaseId);
    query.status = 'published';
    query.currentStateId = phase.phaseId;
    query.phases = [phase];
    renderPage('a1b2c3d4');

    openPeople(tab);

    expect(row(0).getByText(done)).toBeTruthy();
  });

  it('shows the invitees of a phase the live process has left, read only', () => {
    seedInvitees('review');
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    const inviteOnly = screen.getByRole('switch', { name: 'Invite only' });
    fireEvent.click(inviteOnly);
    openPeople('Reviewers');

    expect(inviteOnly.getAttribute('aria-checked')).toBe('true');
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('counts no invitees on a tab that lists hand-assigned reviewers', () => {
    query.status = 'published';
    query.currentStateId = 'review';
    query.phases = [
      { ...review, rules: { reviews: { submit: true, policy: 'none' } } },
      vote,
    ];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('switch', { name: 'Invite only' }));

    expect(peopleTab('Reviewers').textContent).toBe('Reviewers');
  });

  it('adds a typed address to a draft phase, once and in lower case', async () => {
    query.phases = [vote];
    renderPage('e5f6a7b8');
    fireEvent.click(screen.getByRole('switch', { name: 'Invite only' }));
    openPeople('Voters');

    fireEvent.click(screen.getByRole('button', { name: 'Add people' }));
    const dialog = screen.getByRole('dialog', { name: 'Add people' });
    await userEvent.type(
      within(dialog).getByRole('combobox', {
        name: 'Search people on Common, or type an email address',
      }),
      'New@Example.org',
    );
    fireEvent.click(
      await screen.findByRole('option', { name: 'Invite New@Example.org' }),
    );

    expect(
      within(dialog).getByText('New@Example.org', { exact: false }),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(row(0).getByText('new@example.org')).toBeTruthy();
    expect(row(0).getByText('Added')).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Add people' }));
    await userEvent.type(
      screen.getByRole('combobox', {
        name: 'Search people on Common, or type an email address',
      }),
      'NEW@example.org',
    );
    expect(await screen.findByText('No results')).toBeTruthy();
    expect(
      screen.queryByRole('option', { name: 'Invite NEW@example.org' }),
    ).toBeNull();
  });

  it('invites a person found by name on a live phase', async () => {
    query.searchResults = [
      {
        results: [
          {
            id: 'p1',
            name: 'Ada Lovelace',
            user: { email: 'ada@example.org' },
          },
        ],
      },
    ];
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [vote];
    renderPage('e5f6a7b8');
    fireEvent.click(screen.getByRole('switch', { name: 'Invite only' }));
    openPeople('Voters');

    fireEvent.click(screen.getByRole('button', { name: 'Invite people' }));
    await userEvent.type(
      screen.getByRole('combobox', {
        name: 'Search people on Common, or type an email address',
      }),
      'Ada',
    );
    fireEvent.click(
      await screen.findByRole('option', { name: /Ada Lovelace/ }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(row(0).getByText('Ada Lovelace')).toBeTruthy();
    expect(row(0).getByText('Invited')).toBeTruthy();
  });

  it('offers to resend only to someone invited who has not joined', async () => {
    seedInvitees('vote');
    usePhaseInviteesStore.getState().update('instance-1:vote', (people) => ({
      ...people,
      invitees: people.invitees.map((invitee) => ({
        ...invitee,
        at: '2026-01-01T12:00:00.000Z',
      })),
    }));
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [vote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(
      screen.getByRole('button', { name: 'Actions for grace@example.org' }),
    );
    expect(
      screen.queryByRole('menuitem', { name: 'Resend invite' }),
    ).toBeNull();
    await userEvent.keyboard('{Escape}');

    const before = row(2).getByText(/^Invited /).textContent;
    fireEvent.click(
      screen.getByRole('button', { name: 'Actions for alan@example.org' }),
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Resend invite' }));

    expect(row(2).getByText(/^Invited /).textContent).not.toBe(before);
    expect(
      screen.getByText('is marked as invited again.', { exact: false }),
    ).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('offers no resend while the process is a draft', () => {
    seedInvitees('vote');
    query.phases = [vote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(
      screen.getByRole('button', { name: 'Actions for alan@example.org' }),
    );

    expect(
      screen.queryByRole('menuitem', { name: 'Resend invite' }),
    ).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Remove' })).toBeTruthy();
  });

  it('removes someone from the list and says so', async () => {
    seedInvitees('vote');
    query.phases = [vote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(
      screen.getByRole('button', { name: 'Actions for grace@example.org' }),
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));

    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('list').textContent).not.toContain('grace');
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Add people' }),
      ),
    );
    expect(
      screen.getByText('was removed from the list.', { exact: false }),
    ).toBeTruthy();
  });

  it('keeps focus on the invite button once the last invitee is removed', async () => {
    usePhaseInviteesStore.getState().update('instance-1:vote', () => ({
      isInviteOnly: true,
      invitees: [
        {
          email: 'alan@example.org',
          status: 'invited',
          at: new Date().toISOString(),
        },
      ],
    }));
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [vote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(
      screen.getByRole('button', { name: 'Actions for alan@example.org' }),
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));

    expect(screen.getByText('No one invited yet')).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Invite people' }),
      ),
    );
  });

  it('copies another phase’s invitees, skipping anyone already here', () => {
    seedInvitees('review');
    usePhaseInviteesStore.getState().update('instance-1:vote', () => ({
      isInviteOnly: true,
      invitees: [
        {
          email: 'ada@example.org',
          status: 'joined',
          at: new Date().toISOString(),
        },
      ],
    }));
    query.phases = [review, vote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(
      screen.getByRole('button', { name: 'Copy from another phase' }),
    );
    const dialog = screen.getByRole('dialog', {
      name: 'Copy from another phase',
    });
    expect(within(dialog).getByText('3 people')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: /Review/ }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(row(0).getByText('ada@example.org')).toBeTruthy();
    expect(row(0).getByText('Joined')).toBeTruthy();
    expect(row(1).getByText('grace@example.org')).toBeTruthy();
    expect(row(1).getByText('Added')).toBeTruthy();
    expect(row(2).getByText('alan@example.org')).toBeTruthy();
    expect(
      screen.getByText('2 people added from', { exact: false }),
    ).toBeTruthy();
  });

  it('offers no copy from a phase that is no longer invite only', () => {
    seedInvitees('review', false);
    query.phases = [review, vote];
    renderPage('e5f6a7b8');
    fireEvent.click(screen.getByRole('switch', { name: 'Invite only' }));
    openPeople('Voters');

    expect(
      screen.queryByRole('button', { name: 'Copy from another phase' }),
    ).toBeNull();
  });

  it('offers no copy when no other phase has invitees', () => {
    query.phases = [review, vote];
    renderPage('e5f6a7b8');
    fireEvent.click(screen.getByRole('switch', { name: 'Invite only' }));
    openPeople('Voters');

    expect(screen.getByRole('button', { name: 'Add people' })).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Copy from another phase' }),
    ).toBeNull();
  });

  it('offers no way to change the list of a phase the live process has left', () => {
    seedInvitees('review');
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [review, vote];
    renderPage('a1b2c3d4');
    openPeople('Reviewers');

    expect(screen.queryByRole('button', { name: /^Actions for/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Invite people' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Copy from another phase' }),
    ).toBeNull();
  });

  it('keeps invite only to the phase it was set on', () => {
    query.phases = [review, vote];
    renderPage('e5f6a7b8');
    fireEvent.click(screen.getByRole('switch', { name: 'Invite only' }));
    cleanup();

    renderPage('a1b2c3d4');

    expect(
      screen
        .getByRole('switch', { name: 'Invite only' })
        .getAttribute('aria-checked'),
    ).toBe('false');
  });
});

const dateButton = (title: string) =>
  screen.getByRole('button', { name: new RegExp(`^${title}`) });

const day = (date: string) => {
  const button = document.querySelector(`[data-day="${date}"] button`);
  if (!(button instanceof HTMLElement)) {
    throw new Error(`No calendar day ${date}`);
  }
  return button;
};

describe('ProcessAdminPhasePage rubric', () => {
  const addField = (type: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
    fireEvent.click(screen.getByRole('menuitem', { name: type }));
  };
  const fieldName = () => screen.getByRole('textbox', { name: 'Field name' });
  const expandField = (label: string) =>
    fireEvent.click(
      screen.getByRole('button', { name: new RegExp(`^${label}`) }),
    );

  beforeEach(() => {
    // jsdom lays nothing out, so it has no scrolling to do.
    Element.prototype.scrollIntoView = vi.fn();
  });
  const rows = () =>
    within(screen.getByRole('list', { name: 'Review form fields' }))
      .getAllByRole('listitem')
      .map((item) => item.textContent);

  it('adds a field of the chosen type to a review phase and saves it with the phase', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    expect(screen.getByText('No fields yet')).toBeTruthy();

    addField('Yes / No');
    fireEvent.change(fieldName(), { target: { value: 'Eligible?' } });
    fireEvent.click(saveButton());

    expect(
      getCriteria(savedRubric()).map(({ label, criterionType, required }) => ({
        label,
        criterionType,
        required,
      })),
    ).toEqual([
      { label: 'Eligible?', criterionType: 'yes_no', required: true },
    ]);
  });

  it('puts focus in the name of a field just added', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    addField('Rating scale');

    expect(document.activeElement).toBe(fieldName());
  });

  it('starts from the process rubric when the phase has none of its own', () => {
    query.rubricTemplate = clarityRubric;
    query.phases = [review];
    renderPage('a1b2c3d4');

    expect(rows()).toEqual([
      expect.stringContaining('Clarity'),
      expect.stringContaining('Impact'),
    ]);
    expect(saveButton().hasAttribute('disabled')).toBe(true);
  });

  it('removes a field', () => {
    query.phases = [{ ...review, rubricTemplate: clarityRubric }];
    renderPage('a1b2c3d4');

    expandField('Clarity');
    fireEvent.click(screen.getByRole('button', { name: 'Delete Clarity' }));
    fireEvent.click(saveButton());

    expect(getCriteria(savedRubric()).map(({ id }) => id)).toEqual(['impact']);
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Add a field' }),
    );
  });

  it('keeps the overall recommendation last when a field is added', () => {
    query.phases = [{ ...review, rubricTemplate: withRecommendation }];
    renderPage('a1b2c3d4');

    addField('Text');
    fireEvent.change(fieldName(), { target: { value: 'Anything else?' } });
    fireEvent.click(saveButton());

    expect(savedRubric()['x-field-order']?.at(-1)).toBe(
      OVERALL_RECOMMENDATION_KEY,
    );
    expect(getCriteria(savedRubric())).toHaveLength(3);
  });

  it('prefers the phase rubric over the process rubric', () => {
    query.rubricTemplate = addCriterion(
      createEmptyRubricTemplate(),
      'budget',
      'long_text',
      'Budget',
    );
    query.phases = [{ ...review, rubricTemplate: clarityRubric }];
    renderPage('a1b2c3d4');

    expect(rows()).toHaveLength(2);
    expect(screen.queryByText('Budget')).toBeNull();
  });

  it('saves an edited field and leaves the others as they were', () => {
    query.phases = [{ ...review, rubricTemplate: clarityRubric }];
    renderPage('a1b2c3d4');

    expandField('Clarity');
    fireEvent.change(fieldName(), { target: { value: 'Is it clear?' } });
    fireEvent.click(saveButton());

    expect(
      getCriteria(savedRubric()).map(({ id, label }) => ({ id, label })),
    ).toEqual([
      { id: 'clarity', label: 'Is it clear?' },
      { id: 'impact', label: 'Impact' },
    ]);
  });

  it('keeps what both ends of a rating mean when its scale changes', () => {
    query.phases = [
      {
        ...review,
        rubricTemplate: updateScoreLabel(
          updateScoreLabel(clarityRubric, 'clarity', 1, 'Unclear'),
          'clarity',
          5,
          'Crystal clear',
        ),
      },
    ];
    renderPage('a1b2c3d4');

    expandField('Clarity');
    fireEvent.click(screen.getByRole('radio', { name: '1–7' }));

    expect(screen.getByRole('textbox', { name: '7 means' })).toHaveProperty(
      'value',
      'Crystal clear',
    );
    fireEvent.click(saveButton());
    expect(getCriterion(savedRubric(), 'clarity')).toMatchObject({
      maxPoints: 7,
      scoreLabels: ['Unclear', '', '', '', '', '', 'Crystal clear'],
    });
  });

  it('brings back a rating scale when a field switches away and back', async () => {
    query.phases = [
      {
        ...review,
        rubricTemplate: updateScoreLabel(
          setRatingMaximum(clarityRubric, 'clarity', 7),
          'clarity',
          7,
          'Crystal clear',
        ),
      },
    ];
    renderPage('a1b2c3d4');
    const user = userEvent.setup();
    const scoreWith = async (type: string) => {
      await user.click(screen.getByRole('combobox', { name: 'Scored by' }));
      await user.click(await screen.findByRole('option', { name: type }));
    };

    expandField('Clarity');
    await scoreWith('Yes / No');
    expect(screen.queryByRole('radio', { name: '1–7' })).toBeNull();

    await scoreWith('Rating scale');
    expect(
      screen.getByRole('radio', { name: '1–7' }).getAttribute('aria-checked'),
    ).toBe('true');
    expect(screen.getByRole('textbox', { name: '7 means' })).toHaveProperty(
      'value',
      'Crystal clear',
    );
  });

  it("moves focus to the empty form's Add a field after the only field is deleted", () => {
    query.phases = [
      {
        ...review,
        rubricTemplate: addCriterion(
          createEmptyRubricTemplate(),
          'clarity',
          'scored',
          'Clarity',
        ),
      },
    ];
    renderPage('a1b2c3d4');

    expandField('Clarity');
    fireEvent.click(screen.getByRole('button', { name: 'Delete Clarity' }));

    expect(screen.getByText('No fields yet')).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Add a field' }),
    );
  });

  it('saves a field marked required in its settings', () => {
    query.phases = [{ ...review, rubricTemplate: clarityRubric }];
    renderPage('a1b2c3d4');

    expandField('Clarity');
    fireEvent.click(
      screen.getByRole('button', { name: 'Settings for Clarity' }),
    );
    fireEvent.click(screen.getByRole('switch', { name: 'Required' }));
    fireEvent.click(saveButton());

    expect(getCriterion(savedRubric(), 'clarity')?.required).toBe(true);
  });

  it('holds the save while a field has no name, and says why once focus leaves it', () => {
    query.phases = [{ ...review, rubricTemplate: clarityRubric }];
    renderPage('a1b2c3d4');

    expandField('Clarity');
    fireEvent.change(fieldName(), { target: { value: ' ' } });

    expect(saveButton().matches(':disabled')).toBe(true);
    expect(screen.getByText('Fix the review form to save')).toBeTruthy();

    fireEvent.blur(fieldName());
    expect(screen.getByText('Criterion label is required')).toBeTruthy();
  });

  it('saves a rename beside an untouched rubric that is already invalid', () => {
    query.rubricTemplate = addCriterion(
      createEmptyRubricTemplate(),
      'clarity',
      'scored',
      '',
    );
    query.phases = [review];
    renderPage('a1b2c3d4');

    rename('Review', 'Shortlist');
    fireEvent.click(saveButton());

    expect(query.saves.map((save) => save.input)).toEqual([
      { phaseId: 'row-review', name: 'Shortlist' },
    ]);
  });

  it('says a past phase had no fields without asking for one', () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    expect(
      screen.getByText('Reviewers in this phase had no fields to answer.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add a field' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Rubric from a previous process' }),
    ).toBeNull();
  });

  it('starts an empty form from one built for another process', () => {
    const otherProcess = (
      id: string,
      name: string,
      admin: boolean,
    ): RubricSourceDecision => ({
      name,
      processInstance: {
        id,
        access: { admin },
        instanceData: {
          phases: [
            {
              phaseId: 'shortlist',
              name: 'Shortlist',
              rubricTemplate: clarityRubric,
            },
          ],
        },
      },
    });
    query.decisions = [
      otherProcess('instance-1', 'Community Fund', true),
      otherProcess('instance-2', 'Arts Fund', true),
      otherProcess('instance-3', 'Someone Else’s Fund', false),
    ];
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(
      screen.getByRole('button', { name: 'Rubric from a previous process' }),
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('status').textContent).toBe(
      '1 review form to choose from',
    );
    expect(
      within(dialog)
        .getAllByRole('button')
        .map((button) => button.textContent)
        .filter((text) => text?.includes('Fund')),
    ).toEqual(['Arts FundShortlist2 fields']);
    fireEvent.click(within(dialog).getByRole('button', { name: /Arts Fund/ }));

    expect(rows()).toEqual([
      expect.stringContaining('Clarity'),
      expect.stringContaining('Impact'),
    ]);
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Add a field' }),
    );
    fireEvent.click(saveButton());
    expect(getCriteria(savedRubric()).map(({ id }) => id)).toEqual([
      'clarity',
      'impact',
    ]);
  });

  it('says when no other process has a form to start from', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(
      screen.getByRole('button', { name: 'Rubric from a previous process' }),
    );

    expect(
      within(screen.getByRole('dialog')).getByText(
        'None of the other processes you manage has a review form yet.',
      ),
    ).toBeTruthy();
  });

  it('adds the recommendation from the menu, named and pinned after the fields', () => {
    query.phases = [{ ...review, rubricTemplate: clarityRubric }];
    renderPage('a1b2c3d4');

    addField('Recommendation');

    expect(document.activeElement).toBe(fieldName());
    expect(fieldName()).toHaveProperty('value', 'Overall Recommendation');
    expect(screen.queryByRole('combobox', { name: 'Scored by' })).toBeNull();
    expect(
      screen.queryByRole('button', {
        name: 'Drag to reorder Overall Recommendation',
      }),
    ).toBeNull();

    fireEvent.click(saveButton());
    expect(savedRubric()['x-field-order']).toEqual([
      'clarity',
      'impact',
      OVERALL_RECOMMENDATION_KEY,
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
    expect(
      screen.queryByRole('menuitem', { name: 'Recommendation' }),
    ).toBeNull();
  });

  it('offers the recommendation from an empty form', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    addField('Recommendation');

    expect(screen.queryByText('No fields yet')).toBeNull();
    expect(fieldName()).toHaveProperty('value', 'Overall Recommendation');
  });

  it('renames the recommendation and holds the save while it has no name', () => {
    query.phases = [{ ...review, rubricTemplate: withRecommendation }];
    renderPage('a1b2c3d4');

    expandField('Overall Recommendation');
    fireEvent.change(fieldName(), { target: { value: ' ' } });
    expect(saveButton().matches(':disabled')).toBe(true);

    fireEvent.change(fieldName(), { target: { value: 'Fund it?' } });
    fireEvent.click(saveButton());
    expect(getCriterion(savedRubric(), OVERALL_RECOMMENDATION_KEY)?.label).toBe(
      'Fund it?',
    );
    expect(savedRubric()['x-field-order']?.at(-1)).toBe(
      OVERALL_RECOMMENDATION_KEY,
    );
  });

  it('deletes the recommendation', () => {
    query.phases = [{ ...review, rubricTemplate: withRecommendation }];
    renderPage('a1b2c3d4');

    expandField('Overall Recommendation');
    fireEvent.click(
      screen.getByRole('button', { name: 'Delete Overall Recommendation' }),
    );
    fireEvent.click(saveButton());

    expect(
      savedRubric().properties?.[OVERALL_RECOMMENDATION_KEY],
    ).toBeUndefined();
    expect(savedRubric()['x-field-order']).toEqual(['clarity', 'impact']);
  });

  it('previews the form as a reviewer sees it, without saving what is tried', () => {
    query.phases = [{ ...review, rubricTemplate: withRecommendation }];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    const dialog = screen.getByRole('dialog', { name: 'Review form preview' });

    expect(
      within(dialog)
        .getAllByRole('heading', { level: 4 })
        .map((heading) => heading.textContent),
    ).toEqual([
      expect.stringContaining('Clarity'),
      expect.stringContaining('Impact'),
      expect.stringContaining('Overall Recommendation'),
    ]);
    fireEvent.click(within(dialog).getByRole('switch'));
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(saveButton().matches(':disabled')).toBe(true);
  });

  it('previews an empty form with a note instead of fields', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));

    expect(
      within(screen.getByRole('dialog')).getByText(
        'Reviewers have nothing to answer until you add one.',
      ),
    ).toBeTruthy();
  });

  it('shows a past phase rubric without letting it change', () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [{ ...review, rubricTemplate: clarityRubric }, vote];
    renderPage('a1b2c3d4');

    expect(screen.getByText('Clarity')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add a field' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: /^Drag to reorder/ }),
    ).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Field name' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Update' }).matches(':disabled'),
    ).toBe(true);
  });
});
