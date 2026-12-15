// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { YourActivity } from './YourActivity';

const { infiniteQuery, fetchNextPage, flagStatus } = vi.hoisted(() => ({
  infiniteQuery: vi.fn(),
  fetchNextPage: vi.fn(),
  flagStatus: vi.fn(),
}));

vi.mock('@/hooks/useFeatureFlag', () => ({
  useFeatureFlag: () => flagStatus() ?? false,
  useFeatureFlagStatus: flagStatus,
}));
vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: (props: React.ComponentProps<'a'>) => <a {...props} />,
}));
vi.mock('@op/api/client', () => ({
  trpc: {
    notifications: {
      ownActivity: { useSuspenseInfiniteQuery: infiniteQuery },
    },
  },
}));

const ITEMS = [
  {
    id: 'a1',
    verb: 'proposal/followed',
    title: 'Shade trees',
    context: null,
    href: '/decisions/fund/proposal/p1',
    createdAt: '2026-12-15T09:00:00.000Z',
  },
  {
    id: 'a2',
    verb: 'profile/followed',
    title: 'River Trust',
    context: null,
    href: '/org/river-trust',
    createdAt: '2026-12-14T09:00:00.000Z',
  },
  {
    id: 'a3',
    verb: 'post/reaction-added',
    title: 'We planted forty trees',
    context: null,
    href: null,
    createdAt: '2026-12-13T09:00:00.000Z',
  },
  {
    id: 'a4',
    verb: 'proposal/submitted',
    title: 'Bike lanes',
    context: 'Neighbourhood Fund',
    href: '/decisions/fund/proposal/p2',
    createdAt: '2026-12-12T09:00:00.000Z',
  },
  {
    id: 'a5',
    verb: 'decision/joined',
    title: 'Neighbourhood Fund',
    context: null,
    href: '/decisions/fund',
    createdAt: '2026-12-11T09:00:00.000Z',
  },
];

const setActivity = (items: typeof ITEMS, hasNextPage = false) => {
  infiniteQuery.mockReturnValue([
    { pages: [{ items, next: hasNextPage ? 'cursor' : null }] },
    { hasNextPage, fetchNextPage, isFetchingNextPage: false },
  ]);
};

const renderCard = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <YourActivity />
    </NextIntlClientProvider>,
  );

describe('YourActivity', () => {
  beforeEach(() => {
    flagStatus.mockReturnValue(true);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('writes each of your actions as a sentence that links its subject', () => {
    setActivity(ITEMS);
    renderCard();

    const rows = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(rows.map((row) => row.querySelector('p')?.textContent)).toEqual([
      'You followed Shade trees',
      'You followed River Trust',
      'You reacted to We planted forty trees',
      'You submitted Bike lanes to Neighbourhood Fund',
      'You joined Neighbourhood Fund',
    ]);
    expect(
      screen.getByRole('link', { name: 'Bike lanes' }).getAttribute('href'),
    ).toBe('/decisions/fund/proposal/p2');
    expect(
      screen.queryByRole('link', { name: 'We planted forty trees' }),
    ).toBeNull();
  });

  it('loads more of your activity on request', () => {
    setActivity(ITEMS.slice(0, 2), true);
    renderCard();

    fireEvent.click(screen.getByRole('button', { name: 'See more' }));

    expect(fetchNextPage).toHaveBeenCalledOnce();
  });

  it('hides See more when there is nothing more', () => {
    setActivity(ITEMS.slice(0, 2));
    renderCard();

    expect(screen.queryByRole('button', { name: 'See more' })).toBeNull();
  });

  it('renders nothing when you have no activity', () => {
    setActivity([]);
    const { container } = renderCard();

    expect(container.textContent).toBe('');
  });

  it('renders nothing while the notifications flag is off', () => {
    setActivity(ITEMS);
    flagStatus.mockReturnValue(false);
    const { container } = renderCard();

    expect(container.textContent).toBe('');
  });
});
