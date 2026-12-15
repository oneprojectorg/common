// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import {
  type OnUrlUpdateFunction,
  withNuqsTestingAdapter,
} from 'nuqs/adapters/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { NotificationsPage } from './NotificationsPage';

const {
  summaryQueries,
  infiniteQuery,
  fetchNextPage,
  markReadMutate,
  markAllReadMutate,
  flagStatus,
  notFound,
} = vi.hoisted(() => ({
  summaryQueries: vi.fn(),
  infiniteQuery: vi.fn(),
  fetchNextPage: vi.fn(),
  markReadMutate: vi.fn(),
  markAllReadMutate: vi.fn(),
  flagStatus: vi.fn(),
  notFound: vi.fn(),
}));

vi.mock('@/hooks/useFeatureFlag', () => ({
  useFeatureFlag: () => flagStatus() ?? false,
  useFeatureFlagStatus: flagStatus,
}));
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  notFound,
}));
vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: (props: React.ComponentProps<'a'>) => <a {...props} />,
}));
vi.mock('@/components/SettingsModal', () => ({
  SettingsModal: ({
    open,
    initialSection,
  }: {
    open: boolean;
    initialSection?: string;
  }) =>
    open ? (
      <div role="dialog" aria-label="Settings">
        {initialSection}
      </div>
    ) : null,
}));
vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({
      account: { listUserInvites: { invalidate: vi.fn() } },
      decision: { listDecisionProfiles: { invalidate: vi.fn() } },
    }),
    useSuspenseQueries: () => [summaryQueries()],
    profile: {
      acceptInvite: {
        useMutation: () => ({ mutate: vi.fn(), isPending: false }),
      },
      declineInvite: {
        useMutation: () => ({ mutate: vi.fn(), isPending: false }),
      },
    },
    notifications: {
      list: { useSuspenseInfiniteQuery: infiniteQuery },
      markRead: { useMutation: () => ({ mutate: markReadMutate }) },
      markAllRead: {
        useMutation: () => ({ mutate: markAllReadMutate, isPending: false }),
      },
    },
  },
}));

const NOW = new Date(2026, 11, 15, 12, 0);

const notification = (
  index: number,
  createdAt: Date,
  overrides: { readAt?: string | null } = {},
) => ({
  id: `00000000-0000-4000-8000-00000000000${index}`,
  category: 'proposalsAndComments',
  actionRequired: false,
  seenAt: null,
  readAt: '2026-01-01T12:00:00.000Z',
  resolvedAt: null,
  createdAt: createdAt.toISOString(),
  verb: 'proposalComment/posted',
  href: `/decisions/a-decision/proposal/profile-${index}`,
  snapshot: {
    commenterName: 'Ada',
    proposalTitle: `Proposal ${index}`,
    processName: 'A process',
    decisionSlug: 'a-decision',
    proposalProfileId: `profile-${index}`,
    commentExcerpt: 'A comment',
  },
  activity: {
    id: `activity-${index}`,
    actorId: null,
    objectType: 'post',
    objectId: `post-${index}`,
    targetType: 'proposal',
    targetId: `proposal-${index}`,
    createdAt: createdAt.toISOString(),
  },
  actor: null,
  subjectImage: null,
  ...overrides,
});

const someNotification = notification(1, new Date(2026, 11, 15, 9));

const setSummary = ({
  action,
  unread,
  hasAny = true,
}: {
  action: number;
  unread: number;
  hasAny?: boolean;
}) =>
  summaryQueries.mockReturnValue([
    { count: action },
    { count: unread },
    { items: hasAny ? [someNotification] : [], next: null },
  ]);

const setRows = (
  items: unknown[],
  { hasNextPage = false }: { hasNextPage?: boolean } = {},
) =>
  infiniteQuery.mockReturnValue([
    { pages: [{ items, next: hasNextPage ? 'cursor' : null }] },
    { fetchNextPage, hasNextPage, isFetchingNextPage: false },
  ]);

const renderPage = ({
  searchParams = '',
  onUrlUpdate,
}: { searchParams?: string; onUrlUpdate?: OnUrlUpdateFunction } = {}) =>
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <NotificationsPage />
    </NextIntlClientProvider>,
    { wrapper: withNuqsTestingAdapter({ searchParams, onUrlUpdate }) },
  );

const t = en.notifications;

const lastListInput = () => infiniteQuery.mock.lastCall?.[0];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  flagStatus.mockReturnValue(true);
  setRows([someNotification]);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('NotificationsPage', () => {
  it('shows the page heading and description', () => {
    setSummary({ action: 0, unread: 0 });

    renderPage();

    expect(
      screen.getByRole('heading', { level: 1, name: t.pageTitle }),
    ).toBeTruthy();
    expect(screen.getByText(t.pageDescription)).toBeTruthy();
  });

  it('lands on Needs action when something needs action', () => {
    setSummary({ action: 2, unread: 5 });

    renderPage();

    expect(
      screen
        .getByRole('tab', { name: new RegExp(t.needsActionTab) })
        .getAttribute('aria-selected'),
    ).toBe('true');
    expect(lastListInput()).toEqual({ filter: 'action', limit: 12 });
  });

  it('lands on Unread when nothing needs action', () => {
    setSummary({ action: 0, unread: 5 });

    renderPage();

    expect(
      screen
        .getByRole('tab', { name: new RegExp(t.unreadTab) })
        .getAttribute('aria-selected'),
    ).toBe('true');
    expect(lastListInput()).toEqual({ filter: 'unread', limit: 12 });
  });

  it('lands on All when nothing needs action or is unread', () => {
    setSummary({ action: 0, unread: 0 });

    renderPage();

    expect(
      screen.getByRole('tab', { name: t.allTab }).getAttribute('aria-selected'),
    ).toBe('true');
    expect(lastListInput()).toEqual({ filter: 'all', limit: 12 });
  });

  it('keeps the tab named in the URL over the landing tab', () => {
    setSummary({ action: 2, unread: 5 });

    renderPage({ searchParams: '?tab=all' });

    expect(lastListInput()).toEqual({ filter: 'all', limit: 12 });
  });

  it('passes the chosen tab to the list and the URL', async () => {
    setSummary({ action: 2, unread: 5 });
    const onUrlUpdate = vi.fn<OnUrlUpdateFunction>();

    renderPage({ onUrlUpdate });
    fireEvent.click(screen.getByRole('tab', { name: new RegExp(t.unreadTab) }));

    expect(lastListInput()).toEqual({ filter: 'unread', limit: 12 });
    await waitFor(() =>
      expect(onUrlUpdate.mock.lastCall?.[0].searchParams.get('tab')).toBe(
        'unread',
      ),
    );
  });

  it('labels the tablist and shows the counts on their tabs', () => {
    setSummary({ action: 2, unread: 5 });

    renderPage();

    const tablist = screen.getByRole('tablist', { name: t.filterLabel });
    expect(
      within(tablist).getByRole('tab', { name: `${t.needsActionTab} 2` }),
    ).toBeTruthy();
    expect(
      within(tablist).getByRole('tab', { name: `${t.unreadTab} 5` }),
    ).toBeTruthy();
    expect(within(tablist).getByRole('tab', { name: t.allTab })).toBeTruthy();
  });

  it('hides Mark all as read when nothing is unread', () => {
    setSummary({ action: 1, unread: 0 });

    renderPage();

    expect(
      screen.queryByRole('button', { name: t.markAllReadAction }),
    ).toBeNull();
  });

  it('marks everything read', () => {
    setSummary({ action: 0, unread: 3 });

    renderPage();
    fireEvent.click(screen.getByRole('button', { name: t.markAllReadAction }));

    expect(markAllReadMutate).toHaveBeenCalledTimes(1);
  });

  it('hides the toolbar when there are no notifications at all', () => {
    setSummary({ action: 0, unread: 0, hasAny: false });
    setRows([]);

    renderPage();

    expect(screen.queryByRole('tablist')).toBeNull();
    expect(
      screen.queryByRole('button', { name: t.markAllReadAction }),
    ).toBeNull();
    expect(screen.getByText(t.emptyTitle)).toBeTruthy();
    expect(screen.getByText(t.emptyDescription)).toBeTruthy();
  });

  it('opens notification settings from the empty page, and only there', async () => {
    setSummary({ action: 0, unread: 0, hasAny: false });
    setRows([]);

    renderPage();
    fireEvent.click(
      screen.getByRole('button', { name: t.manageNotificationsAction }),
    );

    expect(
      (await screen.findByRole('dialog', { name: 'Settings' })).textContent,
    ).toBe('notifications');
    cleanup();

    setSummary({ action: 0, unread: 0 });
    renderPage({ searchParams: '?tab=unread' });
    expect(screen.getByText(t.unreadEmptyTitle)).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: t.manageNotificationsAction }),
    ).toBeNull();
  });

  it('explains an empty Needs action tab', () => {
    setSummary({ action: 0, unread: 0 });
    setRows([]);

    renderPage({ searchParams: '?tab=action' });

    expect(screen.getByText(t.actionEmptyTitle)).toBeTruthy();
    expect(screen.getByText(t.actionEmptyDescription)).toBeTruthy();
  });

  it('explains an empty Unread tab', () => {
    setSummary({ action: 0, unread: 0 });
    setRows([]);

    renderPage({ searchParams: '?tab=unread' });

    expect(screen.getByText(t.unreadEmptyTitle)).toBeTruthy();
    expect(screen.getByText(t.unreadEmptyDescription)).toBeTruthy();
  });

  it('groups rows under day headings in the order the server sent them', () => {
    setSummary({ action: 0, unread: 0 });
    setRows([
      notification(1, new Date(2026, 11, 15, 9)),
      notification(2, new Date(2026, 11, 15, 1)),
      notification(3, new Date(2026, 11, 14, 22)),
      notification(4, new Date(2026, 11, 11, 10)),
      notification(5, new Date(2026, 9, 3, 10)),
    ]);

    renderPage();

    const headings = screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent);
    expect(headings).toEqual([
      t.todayGroup,
      t.yesterdayGroup,
      t.thisWeekGroup,
      'October 2026',
    ]);
    const today = screen.getByRole('region', { name: t.todayGroup });
    expect(
      within(today)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual([
      '/decisions/a-decision/proposal/profile-1',
      '/decisions/a-decision/proposal/profile-2',
    ]);
  });

  it('puts a row action in its own column after the time', () => {
    setSummary({ action: 1, unread: 0 });
    setRows([
      {
        ...notification(1, new Date(2026, 11, 15, 9)),
        verb: 'review/reminder-requested',
        actionRequired: true,
        href: '/decisions/fund-1/current',
        snapshot: {
          processName: 'Fund 1',
          decisionSlug: 'fund-1',
          remainingCount: 2,
        },
      },
    ]);

    renderPage();

    const link = screen.getByRole('link', { name: /Fund 1/ });
    const [content, time, actions] = Array.from(link.children).slice(-3);
    expect(content?.textContent).not.toContain(t.finishReviewsAction);
    expect(time?.textContent).toBeTruthy();
    expect(actions?.textContent).toBe(t.finishReviewsAction);
  });

  it('marks an unread row read when it is opened', () => {
    setSummary({ action: 0, unread: 1 });
    setRows([notification(1, new Date(2026, 11, 15, 9), { readAt: null })]);

    renderPage();
    fireEvent.click(screen.getByRole('link', { name: /Proposal 1/ }));

    expect(markReadMutate).toHaveBeenCalledWith({
      ids: ['00000000-0000-4000-8000-000000000001'],
    });
  });

  it('loads the next page when the end of the list scrolls into view', () => {
    setSummary({ action: 0, unread: 0 });
    setRows([someNotification], { hasNextPage: true });
    type Report = (entries: Array<{ isIntersecting: boolean }>) => void;
    const observers: Array<{ report: Report; rootMargin?: string }> = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(report: Report, options?: { rootMargin?: string }) {
          observers.push({ report, rootMargin: options?.rootMargin });
        }
        observe() {}
        disconnect() {}
      },
    );

    renderPage();
    const [observer] = observers;
    act(() => {
      observer?.report([{ isIntersecting: true }]);
    });

    expect(observer?.rootMargin).toBe('200px 0px');
    expect(fetchNextPage).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('is not found when the feature is off', () => {
    flagStatus.mockReturnValue(false);
    setSummary({ action: 0, unread: 0 });

    renderPage();

    expect(notFound).toHaveBeenCalled();
  });
});
