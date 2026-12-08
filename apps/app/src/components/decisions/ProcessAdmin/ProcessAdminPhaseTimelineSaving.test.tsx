// @vitest-environment jsdom
import { dynamicImportsSettled } from '@/testing/nextDynamic';
import type { SortableProps } from '@op/sense/Sortable';
import { act, cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { ProcessAdminPhaseTimeline } from './ProcessAdminPhaseTimeline';
import type { StoredPhase } from './phaseReorderPlan';

const { captured, mutate } = vi.hoisted(() => ({
  captured: {
    sortable: null as SortableProps<StoredPhase> | null,
    onSettled: null as null | (() => Promise<void>),
    onError: null as null | ((error: Error) => void),
  },
  mutate: vi.fn(),
}));

vi.mock('next/dynamic', () => import('@/testing/nextDynamic'));
beforeAll(dynamicImportsSettled);

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useRouter: () => ({ prefetch: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => '/',
}));
vi.mock('@/hooks/useForesight', () => ({
  useForesight: () => ({ elementRef: { current: null } }),
}));
vi.mock('@op/sense/Toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('@op/logging/client', () => ({ logger: { error: vi.fn() } }));
vi.mock('@op/api/client', () => ({
  trpc: {
    useSuspenseQueries: () => [[]],
    useUtils: () => ({
      decision: { getDecisionBySlug: { invalidate: async () => {} } },
    }),
    decision: {
      updateDecisionInstance: { useMutation: () => ({ mutate: vi.fn() }) },
      reorderPhases: {
        useMutation: (hook: {
          onSettled: () => Promise<void>;
          onError: (error: Error) => void;
        }) => {
          captured.onSettled = hook.onSettled;
          captured.onError = hook.onError;
          return { mutate };
        },
      },
    },
  },
}));
vi.mock('@op/sense/Sortable', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  Sortable: (props: SortableProps<StoredPhase>) => {
    captured.sortable = props;
    return (
      <div role="list">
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

const phase = (
  id: string,
  name: string,
  rules: StoredPhase['rules'],
): StoredPhase => ({
  id: `row-${id}`,
  slug: `${id}-slug`,
  phaseId: id,
  name,
  rules,
});
const collect = phase('collect', 'Collect', { proposals: { submit: true } });
const review = phase('review', 'Review', { reviews: { submit: true } });
const vote = phase('vote', 'Vote', { voting: { submit: true } });

const timeline = (isEditing: boolean) => (
  <NextIntlClientProvider locale="en" messages={en}>
    <ProcessAdminPhaseTimeline
      slug="community-fund"
      phases={[collect, review, vote]}
      processInstanceId="instance-1"
      canManage
      currentStateId={null}
      hasStarted={false}
      templates={{}}
      isEditing={isEditing}
      reorder={{ instanceId: 'instance-1', isDraft: true }}
    />
  </NextIntlClientProvider>
);

const order = () =>
  screen
    .getAllByRole('listitem')
    .filter((item) => !item.querySelector('li, [role="listitem"]'))
    .map((item) => item.textContent?.match(/Collect|Review|Vote/)?.[0]);
const status = () => screen.getByRole('status').textContent?.trim();

const moveReviewFirst = () =>
  act(() => captured.sortable?.onChange([review, collect, vote], review));
const settle = () => act(async () => captured.onSettled?.());

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('ProcessAdminPhaseTimeline saving a reorder', () => {
  it('says nothing for a save that settles quickly', async () => {
    render(timeline(true));

    moveReviewFirst();
    act(() => vi.advanceTimersByTime(300));
    expect(status()).toBe('');
    await settle();
    act(() => vi.advanceTimersByTime(300));

    expect(status()).toBe('');
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it('says the order is saving once a save runs long, and marks the list busy', async () => {
    render(timeline(true));

    moveReviewFirst();
    act(() => vi.advanceTimersByTime(400));

    expect(status()).toBe('Saving the new order…');
    expect(
      screen
        .getByRole('list', { name: 'Phases, in order' })
        .getAttribute('aria-busy'),
    ).toBe('true');

    await settle();

    expect(status()).toBe('');
  });

  it('keeps the moved order and the status when Done is pressed during a save', async () => {
    const { rerender } = render(timeline(true));

    moveReviewFirst();
    rerender(timeline(false));
    act(() => vi.advanceTimersByTime(400));

    expect(order()).toEqual(['Review', 'Collect', 'Vote']);
    expect(status()).toBe('Saving the new order…');

    rerender(timeline(true));
    expect(order()).toEqual(['Review', 'Collect', 'Vote']);
  });

  it('offers no Advance until a reorder finishes saving', async () => {
    const dates = {
      startDate: '2026-02-01T00:00:00.000Z',
      endDate: '2026-02-28T00:00:00.000Z',
    };
    const liveCollect = { ...collect, ...dates };
    const liveVote = { ...vote, ...dates };
    const liveReview = { ...review, ...dates };
    const liveTimeline = (isEditing: boolean) => (
      <NextIntlClientProvider locale="en" messages={en}>
        <ProcessAdminPhaseTimeline
          slug="community-fund"
          phases={[liveCollect, liveVote, liveReview]}
          processInstanceId="instance-1"
          currentStateId="collect"
          hasStarted
          templates={{}}
          isEditing={isEditing}
          canAdvance
          canManage
          reorder={{ instanceId: 'instance-1', isDraft: false }}
        />
      </NextIntlClientProvider>
    );
    const { rerender } = render(liveTimeline(true));

    act(() =>
      captured.sortable?.onChange(
        [liveCollect, liveReview, liveVote],
        liveReview,
      ),
    );
    act(() => screen.getByRole('button', { name: 'Update dates' }).click());
    rerender(liveTimeline(false));
    expect(screen.queryByRole('button', { name: 'Advance' })).toBeNull();

    await settle();
    expect(screen.getByRole('button', { name: 'Advance' })).toBeTruthy();
  });

  it('goes back to the stored order when the save fails', async () => {
    render(timeline(true));

    moveReviewFirst();
    act(() => captured.onError?.(new Error('boom')));
    await settle();

    expect(order()).toEqual(['Collect', 'Review', 'Vote']);
    expect(captured.sortable?.disabled).toBe(false);
  });
});
