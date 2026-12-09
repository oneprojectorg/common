// @vitest-environment jsdom
import type { SortableProps } from '@op/sense/Sortable';
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { ProcessAdminPhaseReorder } from './ProcessAdminPhaseReorder';
import type { StoredPhase } from './phaseReorderPlan';
import { useReorderPhases } from './useReorderPhases';

interface MutationHook {
  onSuccess?: () => void;
  onError?: (error: Error) => void;
  onSettled?: (
    data: unknown,
    error: unknown,
    variables: unknown,
  ) => Promise<void>;
}

const { captured, mutate, invalidate, toast } = vi.hoisted(() => {
  const captured: {
    sortable: SortableProps<StoredPhase> | null;
    hook: MutationHook;
  } = { sortable: null, hook: {} };

  return {
    captured,
    mutate: vi.fn(),
    invalidate: vi.fn(async () => {}),
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  };
});

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({
      decision: { getDecisionBySlug: { invalidate } },
    }),
    decision: {
      updateDecisionInstance: { useMutation: () => ({ mutate: vi.fn() }) },
      reorderPhases: {
        useMutation: (hook: MutationHook) => {
          captured.hook = hook;
          return { mutate, isPending: false };
        },
      },
    },
  },
}));
vi.mock('@op/sense/Toast', () => ({ toast }));
vi.mock('@op/logging/client', () => ({
  logger: { error: vi.fn() },
}));
// dnd-kit measures layout, which jsdom has none of; the list hands its props here.
vi.mock('@op/sense/Sortable', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  Sortable: (props: SortableProps<StoredPhase>) => {
    captured.sortable = props;
    return (
      <div role="list" aria-label={props['aria-label']}>
        {props.items.map((item, index) => (
          <div role="listitem" key={item.id}>
            {props.children(item, {
              dragHandleProps: {
                ref: () => {},
                tabIndex: 0,
                role: 'button',
                'aria-roledescription': 'sortable',
                'aria-describedby': '',
                'aria-disabled': props.disabled ?? false,
                'aria-pressed': undefined,
              },
              isDragging: false,
              isDropTarget: false,
              index,
            })}
          </div>
        ))}
      </div>
    );
  },
}));

const at = (date: string) => `${date}T12:00:00.000Z`;

const collect: StoredPhase = {
  id: 'row-collect',
  slug: 'aaaa1111',
  phaseId: 'collect',
  name: 'Collect',
  startDate: at('2026-03-01'),
  endDate: at('2026-03-10'),
  rules: { proposals: { submit: true } },
};
const review: StoredPhase = {
  id: 'row-review',
  slug: 'bbbb2222',
  phaseId: 'review',
  name: 'Review',
  startDate: at('2026-03-11'),
  endDate: at('2026-03-15'),
  rules: { reviews: { submit: true } },
};
const vote: StoredPhase = {
  id: 'row-vote',
  slug: 'cccc3333',
  phaseId: 'vote',
  name: 'Vote',
  startDate: at('2026-03-16'),
  endDate: at('2026-03-30'),
  rules: { voting: { submit: true } },
};
const results: StoredPhase = {
  id: 'row-results',
  slug: 'dddd4444',
  phaseId: 'results',
  name: 'Results',
  startDate: at('2026-03-31'),
  endDate: at('2026-03-31'),
};

const renderRail = ({
  phases = [collect, review, vote, results],
  currentStateId = null,
}: {
  phases?: StoredPhase[];
  currentStateId?: string | null;
} = {}) => {
  const view = render(rail({ phases, currentStateId }));
  return {
    ...view,
    rerenderWith: (
      next: StoredPhase[],
      nextCurrentStateId: string | null = currentStateId,
    ) =>
      view.rerender(rail({ phases: next, currentStateId: nextCurrentStateId })),
  };
};

const rail = (props: {
  phases: StoredPhase[];
  currentStateId: string | null;
}) => (
  <NextIntlClientProvider locale="en" messages={en}>
    <Rail {...props} />
  </NextIntlClientProvider>
);

function Rail(props: { phases: StoredPhase[]; currentStateId: string | null }) {
  const saving = useReorderPhases({
    slug: 'community-fund',
    instanceId: 'instance-1',
  });

  return (
    <ProcessAdminPhaseReorder
      {...props}
      saving={saving}
      getCards={(ordered) =>
        new Map(
          ordered.map((phase) => [
            phase.phaseId,
            <span>
              {phase.name} {phase.startDate?.slice(0, 10)}
            </span>,
          ]),
        )
      }
    />
  );
}

const withoutDates = (phase: StoredPhase): StoredPhase => ({
  ...phase,
  startDate: undefined,
  endDate: undefined,
});
// Without its submit rule, so the first phase can move like the rest.
const first = { ...withoutDates(collect), rules: undefined };
const second = withoutDates(review);
const third = withoutDates(vote);
const undated = [first, second, third];

const move = (after: StoredPhase[], moved: StoredPhase) => {
  const { sortable } = captured;
  if (!sortable) {
    throw new Error('The rail rendered no sortable list');
  }
  act(() => sortable.onChange(after, moved));
};

const rowNames = () =>
  within(screen.getByRole('list', { name: 'Phases, in order', hidden: true }))
    .getAllByRole('listitem', { hidden: true })
    .filter((item) => !item.querySelector('li, [role="listitem"]'))
    .map((item) => item.textContent?.split(' ')[0]);

beforeEach(() => {
  vi.clearAllMocks();
  captured.sortable = null;
});
afterEach(cleanup);

describe('ProcessAdminPhaseReorder', () => {
  it('offers a named drag handle on every phase but the submissions and results phases on a draft', () => {
    renderRail();

    expect(
      screen
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Move Review', 'Move Vote']);
  });

  it('keeps the first Collect phase first, with no handle and nothing to drop above it', () => {
    renderRail();

    expect(screen.queryByRole('button', { name: 'Move Collect' })).toBeNull();
    expect(captured.sortable?.items.map((phase) => phase.id)).toEqual([
      'row-review',
      'row-vote',
    ]);
    expect(rowNames()).toEqual(['Collect', 'Review', 'Vote', 'Results']);
  });

  it('pins only the first of two Collect phases', () => {
    const secondCollect: StoredPhase = {
      ...collect,
      id: 'row-second-collect',
      slug: 'eeee5555',
      phaseId: 'second-collect',
      name: 'Shortlist',
    };
    renderRail({ phases: [collect, review, secondCollect, vote, results] });

    expect(captured.sortable?.items.map((phase) => phase.id)).toEqual([
      'row-review',
      'row-second-collect',
      'row-vote',
    ]);
  });

  it('still lets a first phase that is not a Collect phase move', () => {
    renderRail({ phases: [review, vote, results] });

    expect(
      screen
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Move Review', 'Move Vote']);
    expect(captured.sortable?.items.map((phase) => phase.id)).toEqual([
      'row-review',
      'row-vote',
    ]);
  });

  it('backs each movable card so a dragged card hides the one beneath it', () => {
    renderRail();

    expect(
      screen.getByText('Vote 2026-03-16').parentElement?.className,
    ).toContain('bg-background');
  });

  it('offers no handle on a live process for phases up to the current one', () => {
    renderRail({ currentStateId: 'collect' });

    expect(
      screen
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Move Review', 'Move Vote']);
  });

  it.each([
    ['one phase', 'review'],
    ['no phase', 'vote'],
  ])('shows plain cards when %s can move', (_label, currentStateId) => {
    renderRail({ currentStateId });

    expect(captured.sortable).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(rowNames()).toEqual(['Collect', 'Review', 'Vote', 'Results']);
  });

  it('previews the order and lists the phases whose dates move before writing', async () => {
    renderRail();

    move([vote, review], vote);

    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Moving Vote shifts phase dates');
    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      expect.stringMatching(
        /^Vote.*Mar 16\s–\s30, 2026.*changes to.*Mar 11\s–\s25, 2026$/,
      ),
      expect.stringMatching(
        /^Review.*Mar 11\s–\s15, 2026.*changes to.*Mar 26\s–\s30, 2026$/,
      ),
    ]);
    expect(
      within(dialog).getByText('2 other phases keep their dates.'),
    ).toBeTruthy();
    expect(rowNames()).toEqual(['Collect', 'Vote', 'Review', 'Results']);
    expect(mutate).not.toHaveBeenCalled();
  });

  it('writes the new order with the reflowed dates on Update dates', async () => {
    const user = userEvent.setup();
    renderRail();

    move([vote, review], vote);
    await user.click(
      await screen.findByRole('button', { name: 'Update dates' }),
    );

    expect(mutate).toHaveBeenCalledWith(
      {
        instanceId: 'instance-1',
        phases: [
          {
            phaseId: 'row-collect',
            startDate: at('2026-03-01'),
            endDate: at('2026-03-10'),
          },
          {
            phaseId: 'row-vote',
            startDate: at('2026-03-11'),
            endDate: at('2026-03-25'),
          },
          {
            phaseId: 'row-review',
            startDate: at('2026-03-26'),
            endDate: at('2026-03-30'),
          },
          {
            phaseId: 'row-results',
            startDate: at('2026-03-31'),
            endDate: at('2026-03-31'),
          },
        ],
      },
      { onSuccess: expect.any(Function) },
    );
    expect(screen.getByText('Vote 2026-03-11')).toBeTruthy();
  });

  it('puts the order back and writes nothing on Keep current order', async () => {
    const user = userEvent.setup();
    renderRail();

    move([vote, review], vote);
    await user.click(
      await screen.findByRole('button', { name: 'Keep current order' }),
    );

    expect(mutate).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(rowNames()).toEqual(['Collect', 'Review', 'Vote', 'Results']),
    );
  });

  it('reorders undated phases at once, with no dialog', () => {
    renderRail({ phases: undated });

    move([third, second], third);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mutate).toHaveBeenCalledWith(
      {
        instanceId: 'instance-1',
        phases: [first, third, second].map(({ id }) => ({
          phaseId: id,
          startDate: undefined,
          endDate: undefined,
        })),
      },
      { onSuccess: expect.any(Function) },
    );
  });

  it('keeps phases up to the current one and results out of the sortable list', () => {
    renderRail({ currentStateId: 'collect' });

    expect(captured.sortable?.items.map((phase) => phase.id)).toEqual([
      'row-review',
      'row-vote',
    ]);
    const rail = screen.getByRole('list', { name: 'Phases, in order' });
    expect(
      within(rail).getByRole('list', { name: 'Phases you can move' }),
    ).toBeTruthy();
    expect(rowNames()).toEqual(['Collect', 'Review', 'Vote', 'Results']);
  });

  it('keeps the locked phases first when a movable phase moves to the top', async () => {
    const user = userEvent.setup();
    renderRail({ currentStateId: 'collect' });

    move([vote, review], vote);
    await screen.findByRole('dialog');
    expect(rowNames()).toEqual(['Collect', 'Vote', 'Review', 'Results']);
    await user.click(screen.getByRole('button', { name: 'Update dates' }));

    expect(mutate).toHaveBeenCalledWith(
      {
        instanceId: 'instance-1',
        phases: [
          {
            phaseId: 'row-collect',
            startDate: at('2026-03-01'),
            endDate: at('2026-03-10'),
          },
          {
            phaseId: 'row-vote',
            startDate: at('2026-03-11'),
            endDate: at('2026-03-25'),
          },
          {
            phaseId: 'row-review',
            startDate: at('2026-03-26'),
            endDate: at('2026-03-30'),
          },
          {
            phaseId: 'row-results',
            startDate: at('2026-03-31'),
            endDate: at('2026-03-31'),
          },
        ],
      },
      { onSuccess: expect.any(Function) },
    );
  });

  it('explains a move when the current phase is missing and writes nothing', async () => {
    renderRail({ currentStateId: 'gone' });

    move([vote, review], vote);

    const alert = await screen.findByRole('alertdialog');
    expect(alert.textContent).toContain("Phases can't be reordered");
    expect(mutate).not.toHaveBeenCalled();
    expect(rowNames()).toEqual(['Collect', 'Review', 'Vote', 'Results']);
  });

  it("closes a refused move's explanation on Got it", async () => {
    const user = userEvent.setup();
    renderRail({ currentStateId: 'gone' });

    move([vote, review], vote);
    await user.click(await screen.findByRole('button', { name: 'Got it' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });

  it('closes the dialog without writing when the phases change under it', async () => {
    const { rerenderWith } = renderRail();

    move([vote, review], vote);
    await screen.findByRole('dialog');
    rerenderWith([
      { ...collect, endDate: at('2026-03-09') },
      review,
      vote,
      results,
    ]);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mutate).not.toHaveBeenCalled();
    expect(toast.info).toHaveBeenCalledWith(
      "The phases changed while you were deciding, so that move wasn't applied. Try it again.",
    );
  });

  it('closes the dialog when the current phase moves under it', async () => {
    const { rerenderWith } = renderRail({ currentStateId: 'collect' });

    move([vote, review], vote);
    await screen.findByRole('dialog');
    rerenderWith([collect, review, vote, results], 'review');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(mutate).not.toHaveBeenCalled();
  });

  it('keeps the dialog open when a refetch brings the same phases back', async () => {
    const { rerenderWith } = renderRail();

    move([vote, review], vote);
    await screen.findByRole('dialog');
    rerenderWith([{ ...collect }, { ...review }, { ...vote }, { ...results }]);

    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(toast.info).not.toHaveBeenCalled();
  });

  it('falls back to the stored order and says so when the write fails', async () => {
    renderRail({ phases: undated });

    move([third, second], third);
    expect(rowNames()).toEqual(['Collect', 'Vote', 'Review']);

    act(() => captured.hook.onError?.(new Error('boom')));
    await act(() =>
      captured.hook.onSettled?.(
        undefined,
        new Error('boom'),
        mutate.mock.calls[0]?.[0],
      ),
    );

    expect(toast.error).toHaveBeenCalled();
    expect(rowNames()).toEqual(['Collect', 'Review', 'Vote']);
  });

  it('locks every handle while a save runs, through a refetch, and frees them after', async () => {
    const { rerenderWith } = renderRail({ phases: undated });
    const handle = () => screen.getByRole('button', { name: 'Move Vote' });
    const instructions = () =>
      captured.sortable?.accessibility?.screenReaderInstructions?.draggable;

    move([third, second], third);
    rerenderWith([first, third, { ...second, name: 'Review' }]);

    expect(captured.sortable?.disabled).toBe(true);
    expect(handle().getAttribute('aria-disabled')).toBe('true');
    expect(instructions()).toBe(
      'Phases can be moved again once the new order is saved.',
    );

    await act(() => captured.hook.onSettled?.(undefined, null, undefined));

    expect(captured.sortable?.disabled).toBe(false);
    expect(handle().getAttribute('aria-disabled')).toBe('false');
    expect(instructions()).toMatch(/^To pick up a phase/);
  });

  it('leaves the handles free when the dates dialog is cancelled', async () => {
    const user = userEvent.setup();
    renderRail();

    move([vote, review], vote);
    await user.click(
      await screen.findByRole('button', { name: 'Keep current order' }),
    );

    expect(captured.sortable?.disabled).toBe(false);
    expect(mutate).not.toHaveBeenCalled();
  });

  it('starts a fresh refetch once the write settles, not one already running', async () => {
    renderRail();

    await act(() => captured.hook.onSettled?.(undefined, null, undefined));

    expect(invalidate).toHaveBeenCalledWith({ slug: 'community-fund' });
  });

  it('announces moves by phase name and position', () => {
    renderRail();

    const announcements = captured.sortable?.accessibility?.announcements;
    const active = {
      id: 'row-vote',
      data: { current: undefined },
      rect: { current: { initial: null, translated: null } },
    };

    const over = {
      id: 'row-review',
      disabled: false,
      data: { current: undefined },
      rect: { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 },
    };

    expect(announcements?.onDragStart({ active })).toBe(
      'Picked up Vote. It is in position 3 of 4.',
    );
    expect(announcements?.onDragOver({ active, over })).toBe(
      'Vote moved to position 2 of 4.',
    );
    expect(announcements?.onDragOver({ active, over: null })).toBeUndefined();
    expect(announcements?.onDragEnd({ active, over })).toBeUndefined();
    expect(announcements?.onDragEnd({ active, over: null })).toBe(
      'Move cancelled. Vote stays where it was.',
    );
    expect(announcements?.onDragCancel({ active, over: null })).toBe(
      'Move cancelled. Vote stays where it was.',
    );
  });
});
