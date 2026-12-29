// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { NotificationsMenu } from './NotificationsMenu';

const { listQuery, unreadCountQuery, unreadCountBadgeQuery, markReadMutate } =
  vi.hoisted(() => ({
    listQuery: vi.fn(),
    unreadCountQuery: vi.fn(),
    unreadCountBadgeQuery: vi.fn(),
    markReadMutate: vi.fn(),
  }));

vi.mock('@/hooks/useFeatureFlag', () => ({ useFeatureFlag: () => true }));
vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: (props: React.ComponentProps<'a'>) => <a {...props} />,
}));
vi.mock('@op/api/client', () => ({
  trpc: {
    notifications: {
      list: { useSuspenseQuery: listQuery },
      unreadCount: {
        useSuspenseQuery: unreadCountQuery,
        useQuery: unreadCountBadgeQuery,
      },
      markRead: { useMutation: () => ({ mutate: markReadMutate }) },
      markAllRead: {
        useMutation: () => ({ mutate: vi.fn(), isPending: false }),
      },
    },
  },
}));

const readNotification = (index: number) => ({
  id: `00000000-0000-4000-8000-00000000000${index}`,
  category: 'proposalsAndComments',
  actionRequired: false,
  seenAt: null,
  readAt: '2026-01-01T12:00:00.000Z',
  createdAt: '2026-01-01T11:00:00.000Z',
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
    createdAt: '2026-01-01T11:00:00.000Z',
  },
});

const renderMenu = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <NotificationsMenu />
    </NextIntlClientProvider>,
  );

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('NotificationsMenu', () => {
  it('shows the unread badge once a failed count read succeeds', () => {
    unreadCountQuery.mockImplementation(() => {
      throw new Error('count failed');
    });
    unreadCountBadgeQuery.mockReturnValue({ data: undefined });

    const { rerender } = renderMenu();

    unreadCountQuery.mockReturnValue([{ count: 3 }]);
    unreadCountBadgeQuery.mockReturnValue({ data: { count: 3 } });
    rerender(
      <NextIntlClientProvider locale="en" messages={en}>
        <NotificationsMenu />
      </NextIntlClientProvider>,
    );

    expect(screen.getByText('3 unread')).toBeTruthy();
  });

  it('offers mark all as read when only older notifications are unread', async () => {
    listQuery.mockReturnValue([
      { items: Array.from({ length: 10 }, (_, i) => readNotification(i)) },
    ]);
    unreadCountQuery.mockReturnValue([{ count: 3 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    expect(
      await screen.findByRole('button', {
        name: en.notifications.markAllReadAction,
      }),
    ).toBeTruthy();
  });

  it('names the panel with its title', async () => {
    listQuery.mockReturnValue([{ items: [] }]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    expect(
      await screen.findByRole('dialog', {
        name: en.notifications.panelTitle,
      }),
    ).toBeTruthy();
  });

  it('renders a proposal comment row that links to the address the server built', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          { ...readNotification(1), href: '/decisions/from-server/proposal/x' },
        ],
      },
    ]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    const link = await screen.findByRole('link', { name: /Proposal 1/ });
    expect(link.getAttribute('href')).toBe('/decisions/from-server/proposal/x');
    expect(link.textContent).toContain('Ada');
    expect(link.textContent).toContain('A comment');
  });

  it('renders a reply row that links to the parent post', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            verb: 'comment/posted',
            href: '/profile/riverside/posts/post-0',
            snapshot: {
              commenterName: 'Ada',
              commentExcerpt: 'Count me in',
              parentExcerpt: 'We are planting trees',
              parentPostId: 'post-0',
              organizationSlug: 'riverside',
              decisionSlug: null,
              threadPostId: 'post-0',
            },
          },
        ],
      },
    ]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    const link = await screen.findByRole('link', {
      name: /Ada commented on your post/,
    });
    expect(link.getAttribute('href')).toBe('/profile/riverside/posts/post-0');
    expect(link.textContent).toContain('Count me in');
  });

  it('renders a reply on a project update as a reply on the project, with the replier and the reply', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            verb: 'comment/posted',
            href: '/projects/shade-trees',
            snapshot: {
              commenterName: 'Ada',
              commentExcerpt: 'When do you start?',
              parentExcerpt: 'We planted ten trees',
              parentPostId: 'post-0',
              organizationSlug: null,
              decisionSlug: null,
              projectName: 'Shade trees',
              projectSlug: 'shade-trees',
              threadPostId: 'post-0',
            },
          },
        ],
      },
    ]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    const link = await screen.findByRole('link', {
      name: /Reply on Shade trees/,
    });
    expect(link.getAttribute('href')).toBe('/projects/shade-trees');
    expect(link.textContent).toContain('Ada: When do you start?');
  });

  it('renders a project update row that links to the project', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            category: 'thingsYouFollow',
            verb: 'projectUpdate/posted',
            href: '/projects/riverside-garden',
            snapshot: {
              authorName: 'Ada',
              projectName: 'Riverside Garden',
              projectSlug: 'riverside-garden',
              updateExcerpt: 'We planted ten trees',
            },
          },
        ],
      },
    ]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    const link = await screen.findByRole('link', {
      name: /Ada posted an update in Riverside Garden/,
    });
    expect(link.getAttribute('href')).toBe('/projects/riverside-garden');
    expect(link.textContent).toContain('We planted ten trees');
  });

  it.each([
    {
      verb: 'projectSteward/accepted',
      summary: /Tool Library joined Shade trees as a steward/,
    },
    {
      verb: 'projectSteward/declined',
      summary: /Tool Library declined to co-steward Shade trees/,
    },
  ])(
    'renders a $verb row that links to the project',
    async ({ verb, summary }) => {
      listQuery.mockReturnValue([
        {
          items: [
            {
              ...readNotification(1),
              category: 'relationshipRequests',
              verb,
              href: '/projects/shade-trees',
              snapshot: {
                organizationName: 'Tool Library',
                projectName: 'Shade trees',
                projectSlug: 'shade-trees',
              },
            },
          ],
        },
      ]);
      unreadCountQuery.mockReturnValue([{ count: 0 }]);

      renderMenu();
      fireEvent.click(
        screen.getByRole('button', { name: en.notifications.openLabel }),
      );

      const link = await screen.findByRole('link', { name: summary });
      expect(link.getAttribute('href')).toBe('/projects/shade-trees');
    },
  );

  it('renders a project archived row with the reason that links to the project', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            category: 'thingsYouFollow',
            verb: 'project/archived',
            href: '/projects/shade-trees',
            snapshot: {
              projectName: 'Shade trees',
              projectSlug: 'shade-trees',
              noteExcerpt: 'The site closed for good.',
            },
          },
        ],
      },
    ]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    const link = await screen.findByRole('link', {
      name: /Shade trees was archived/,
    });
    expect(link.getAttribute('href')).toBe('/projects/shade-trees');
    expect(link.textContent).toContain('The site closed for good.');
  });

  it('renders the row without a link when the server sends no address', async () => {
    listQuery.mockReturnValue([
      { items: [{ ...readNotification(1), href: null }] },
    ]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    expect(await screen.findByText('A comment')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('marks an unread row read when it is opened', async () => {
    const unread = { ...readNotification(1), readAt: null };
    listQuery.mockReturnValue([{ items: [unread] }]);
    unreadCountQuery.mockReturnValue([{ count: 1 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );
    fireEvent.click(await screen.findByRole('link', { name: /Proposal 1/ }));

    expect(markReadMutate).toHaveBeenCalledWith({ ids: [unread.id] });
  });
});
