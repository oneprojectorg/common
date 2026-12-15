// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { NotificationsMenu } from './NotificationsMenu';

const {
  listQuery,
  unreadCountQuery,
  unseenCountQuery,
  markReadMutate,
  markSeenMutate,
  setUnseenCount,
  invalidateUnseenCount,
  acceptInviteMutate,
  declineInviteMutate,
  invalidateDecisionProfiles,
  invalidateNotifications,
  invalidateUserInvites,
} = vi.hoisted(() => ({
  listQuery: vi.fn(),
  unreadCountQuery: vi.fn(),
  unseenCountQuery: vi.fn(),
  markReadMutate: vi.fn(),
  markSeenMutate: vi.fn(),
  setUnseenCount: vi.fn(),
  invalidateUnseenCount: vi.fn(),
  acceptInviteMutate: vi.fn(),
  declineInviteMutate: vi.fn(),
  invalidateDecisionProfiles: vi.fn(),
  invalidateNotifications: vi.fn(),
  invalidateUserInvites: vi.fn(),
}));

vi.mock('@/hooks/useFeatureFlag', () => ({ useFeatureFlag: () => true }));
vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: (props: React.ComponentProps<'a'>) => <a {...props} />,
}));
vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({
      notifications: {
        invalidate: invalidateNotifications,
        unseenCount: {
          setData: setUnseenCount,
          invalidate: invalidateUnseenCount,
        },
      },
      account: { listUserInvites: { invalidate: invalidateUserInvites } },
      decision: {
        listDecisionProfiles: { invalidate: invalidateDecisionProfiles },
      },
    }),
    profile: {
      acceptInvite: {
        useMutation: () => ({ mutate: acceptInviteMutate, isPending: false }),
      },
      declineInvite: {
        useMutation: () => ({ mutate: declineInviteMutate, isPending: false }),
      },
    },
    notifications: {
      list: { useSuspenseQuery: listQuery },
      unreadCount: { useSuspenseQuery: unreadCountQuery },
      unseenCount: { useQuery: unseenCountQuery },
      markRead: { useMutation: () => ({ mutate: markReadMutate }) },
      markSeen: { useMutation: () => ({ mutate: markSeenMutate }) },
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
  resolvedAt: null,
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
  actor: null,
  subjectImage: null,
});

const getRowLines = (row: HTMLElement) => {
  const [content, time] = Array.from(row.children).slice(-2);
  const lineParent =
    content?.querySelector(':scope > [aria-live="polite"]') ?? content;
  return {
    lines: Array.from(lineParent?.children ?? []).map(
      (line) => line.textContent,
    ),
    time: time?.textContent,
  };
};

const renderMenu = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <NotificationsMenu />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  unseenCountQuery.mockReturnValue({ data: { count: 0 } });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('NotificationsMenu', () => {
  it('names the bell with the count of new notifications', () => {
    unseenCountQuery.mockReturnValue({ data: { count: 3 } });

    renderMenu();

    expect(
      screen.getByRole('button', { name: 'Open notifications, 3 new' }),
    ).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
  });

  it('caps the badge at 9+', () => {
    unseenCountQuery.mockReturnValue({ data: { count: 12 } });

    renderMenu();

    expect(screen.getByText('9+')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Open notifications, 12 new' }),
    ).toBeTruthy();
  });

  it('marks everything seen and clears the badge when the bell opens', async () => {
    unseenCountQuery.mockReturnValue({ data: { count: 2 } });
    listQuery.mockReturnValue([{ items: [] }]);
    unreadCountQuery.mockReturnValue([{ count: 2 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: 'Open notifications, 2 new' }),
    );

    expect(markSeenMutate).toHaveBeenCalledTimes(1);
    expect(setUnseenCount).toHaveBeenCalledWith(undefined, { count: 0 });
  });

  it('marks a count that arrives while the bell is open seen', async () => {
    listQuery.mockReturnValue([{ items: [] }]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    const { rerender } = renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );
    await screen.findByText(en.notifications.emptyTitle);
    expect(markSeenMutate).not.toHaveBeenCalled();

    unseenCountQuery.mockReturnValue({ data: { count: 1 } });
    rerender(
      <NextIntlClientProvider locale="en" messages={en}>
        <NotificationsMenu />
      </NextIntlClientProvider>,
    );

    expect(markSeenMutate).toHaveBeenCalledTimes(1);
  });

  it('restores the count after a failed seen write and retries only on the next open', async () => {
    unseenCountQuery.mockReturnValue({ data: { count: 2 } });
    listQuery.mockReturnValue([{ items: [] }]);
    unreadCountQuery.mockReturnValue([{ count: 2 }]);
    markSeenMutate.mockImplementation(
      (_input: unknown, options: { onError: () => void }) => options.onError(),
    );
    const rerenderMenu = () =>
      rerender(
        <NextIntlClientProvider locale="en" messages={en}>
          <NotificationsMenu />
        </NextIntlClientProvider>,
      );

    const { rerender } = renderMenu();
    const bell = screen.getByRole('button', {
      name: 'Open notifications, 2 new',
    });
    fireEvent.click(bell);
    await screen.findByText(en.notifications.emptyTitle);
    rerenderMenu();

    expect(markSeenMutate).toHaveBeenCalledTimes(1);
    expect(invalidateUnseenCount).toHaveBeenCalledTimes(1);

    fireEvent.click(bell);
    fireEvent.click(bell);
    await screen.findByText(en.notifications.emptyTitle);

    expect(markSeenMutate).toHaveBeenCalledTimes(2);
  });

  it('keeps the panel header while the recent fallback loads', async () => {
    listQuery.mockImplementation(({ filter }: { filter?: string }) => {
      if (filter === 'unread') {
        return [{ items: [] }];
      }
      throw new Promise(() => {});
    });
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    expect(
      await screen.findByRole('heading', { name: en.notifications.panelTitle }),
    ).toBeTruthy();
  });

  it('skips the recent fallback when there are unread rows', async () => {
    listQuery.mockReturnValue([
      { items: [{ ...readNotification(1), readAt: null }] },
    ]);
    unreadCountQuery.mockReturnValue([{ count: 1 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );
    await screen.findByRole('link', { name: /Proposal 1/ });

    expect(listQuery).not.toHaveBeenCalledWith({ limit: 5 });
  });

  it('writes nothing on open when nothing is new', async () => {
    listQuery.mockReturnValue([{ items: [] }]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );
    await screen.findByText(en.notifications.emptyTitle);

    expect(markSeenMutate).not.toHaveBeenCalled();
  });

  it('lists the unread rows when there are any', async () => {
    listQuery.mockImplementation(({ filter }: { filter?: string }) =>
      filter === 'unread'
        ? [{ items: [{ ...readNotification(1), readAt: null }] }]
        : [{ items: [readNotification(2)] }],
    );
    unreadCountQuery.mockReturnValue([{ count: 1 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    expect(
      await screen.findByRole('link', { name: /Proposal 1/ }),
    ).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Proposal 2/ })).toBeNull();
  });

  it('falls back to the five most recent rows when nothing is unread', async () => {
    listQuery.mockImplementation(({ filter }: { filter?: string }) =>
      filter === 'unread'
        ? [{ items: [] }]
        : [{ items: [readNotification(2)] }],
    );
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    expect(
      await screen.findByRole('link', { name: /Proposal 2/ }),
    ).toBeTruthy();
    expect(listQuery).toHaveBeenCalledWith({ limit: 5 });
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

  it('explains an empty inbox', async () => {
    listQuery.mockReturnValue([{ items: [] }]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    expect(await screen.findByText(en.notifications.emptyTitle)).toBeTruthy();
    expect(screen.getByText(en.notifications.emptyDescription)).toBeTruthy();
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

  it('lays a row out as subject, description and time', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          readNotification(1),
          {
            ...readNotification(2),
            verb: 'decision/phase-transitioned',
            href: '/decisions/neighbourhood-fund',
            snapshot: {
              processName: 'Neighbourhood Fund',
              fromPhaseName: 'Proposals',
              toPhaseName: 'Voting',
              decisionSlug: 'neighbourhood-fund',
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

    const [comment, phase] = await screen.findAllByRole('link');
    const commentRow = getRowLines(comment!);
    expect(commentRow.lines).toEqual(['Ada', 'Commented on Proposal 1']);
    expect(commentRow.time).toMatch(/ago|\d/);
    expect(getRowLines(phase!).lines).toEqual([
      'Neighbourhood Fund',
      'Moved from Proposals to Voting',
    ]);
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
    expect(getRowLines(link).lines).toEqual(['Ada', 'Commented on Proposal 1']);
    expect(link.textContent).not.toContain('A comment');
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
      name: /Ada\s*Commented on your post/,
    });
    expect(link.getAttribute('href')).toBe('/profile/riverside/posts/post-0');
    expect(getRowLines(link).lines).toEqual(['Ada', 'Commented on your post']);
    expect(link.textContent).not.toContain('Count me in');
  });

  it('renders a like row and a fallback for another reaction type', async () => {
    const reaction = (index: number, reactionType: string) => ({
      ...readNotification(index),
      verb: 'post/reaction-added',
      href: `/profile/riverside/posts/post-${index}`,
      snapshot: {
        reactorName: 'Ada',
        reactionType,
        postExcerpt: 'We are planting trees',
        postId: `post-${index}`,
        organizationSlug: 'riverside',
        decisionSlug: null,
        proposalProfileId: null,
        threadPostId: `post-${index}`,
      },
    });
    listQuery.mockReturnValue([
      { items: [reaction(1, 'like'), reaction(2, 'celebrate')] },
    ]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    const liked = await screen.findByRole('link', {
      name: /Ada\s*Liked your post/,
    });
    expect(liked.getAttribute('href')).toBe('/profile/riverside/posts/post-1');
    expect(
      screen.getByRole('link', { name: /Ada\s*Reacted to your post/ }),
    ).toBeTruthy();
  });

  it('renders a revision request row that leads to the proposal editor', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            verb: 'review/revision-requested',
            actionRequired: true,
            href: '/decisions/neighbourhood-fund/proposal/proposal-1/edit',
            snapshot: {
              proposalTitle: 'Shade trees',
              processName: 'Neighbourhood Fund',
              decisionSlug: 'neighbourhood-fund',
              proposalProfileId: 'proposal-1',
              requestExcerpt: 'Please add a budget.',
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

    const row = await screen.findByRole('link', {
      name: /Shade trees\s*Changes requested in Neighbourhood Fund/,
    });
    expect(row.getAttribute('href')).toBe(
      '/decisions/neighbourhood-fund/proposal/proposal-1/edit',
    );
    expect(getRowLines(row).lines).toEqual([
      'Shade trees',
      'Changes requested in Neighbourhood Fund',
      en.notifications.reviseProposalAction,
    ]);
    expect(row.textContent).not.toContain('Please add a budget.');
  });

  it('renders a resolved revision request as a confirmation without the action', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            verb: 'review/revision-requested',
            actionRequired: true,
            resolvedAt: '2026-01-02T09:00:00.000Z',
            href: '/decisions/neighbourhood-fund/proposal/proposal-1/edit',
            snapshot: {
              proposalTitle: 'Shade trees',
              processName: 'Neighbourhood Fund',
              decisionSlug: 'neighbourhood-fund',
              proposalProfileId: 'proposal-1',
              requestExcerpt: 'Please add a budget.',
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

    const row = await screen.findByRole('link', {
      name: /You resubmitted Shade trees/,
    });
    expect(row.textContent).not.toContain(
      en.notifications.reviseProposalAction,
    );
    expect(row.textContent).not.toContain('Please add a budget.');
  });

  it('renders a resubmission as a review action until the review is in', async () => {
    const resubmission = (index: number, resolvedAt: string | null) => ({
      ...readNotification(index),
      verb: 'review/proposal-revision-submitted',
      actionRequired: true,
      resolvedAt,
      href: `/decisions/neighbourhood-fund/reviews/assignment-${index}`,
      snapshot: {
        authorName: 'Ada',
        proposalTitle: `Shade trees ${index}`,
        processName: 'Neighbourhood Fund',
        decisionSlug: 'neighbourhood-fund',
        assignmentId: `assignment-${index}`,
      },
    });
    listQuery.mockReturnValue([
      {
        items: [
          resubmission(1, null),
          resubmission(2, '2026-01-02T09:00:00.000Z'),
        ],
      },
    ]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    const open = await screen.findByRole('link', {
      name: /Ada\s*Resubmitted Shade trees 1 for your review/,
    });
    expect(open.getAttribute('href')).toBe(
      '/decisions/neighbourhood-fund/reviews/assignment-1',
    );
    expect(open.textContent).toContain(en.notifications.reviewAgainAction);
    const resolved = screen.getByRole('link', {
      name: /You reviewed Shade trees 2/,
    });
    expect(resolved.textContent).not.toContain(
      en.notifications.reviewAgainAction,
    );
  });

  it('renders a review reminder as an action until the reviews are done', async () => {
    const reminder = (
      index: number,
      remainingCount: number,
      resolvedAt: string | null,
    ) => ({
      ...readNotification(index),
      verb: 'review/reminder-requested',
      actionRequired: true,
      resolvedAt,
      href: `/decisions/fund-${index}/current`,
      snapshot: {
        processName: `Fund ${index}`,
        decisionSlug: `fund-${index}`,
        remainingCount,
      },
    });
    listQuery.mockReturnValue([
      {
        items: [
          reminder(1, 1, null),
          reminder(2, 3, null),
          reminder(3, 2, '2026-01-02T09:00:00.000Z'),
        ],
      },
    ]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    const one = await screen.findByRole('link', {
      name: /Fund 1\s*1 review left/,
    });
    expect(one.getAttribute('href')).toBe('/decisions/fund-1/current');
    expect(getRowLines(one).lines).toEqual([
      'Fund 1',
      '1 review left',
      en.notifications.finishReviewsAction,
    ]);
    expect(
      screen.getByRole('link', { name: /Fund 2\s*3 reviews left/ }),
    ).toBeTruthy();
    const done = screen.getByRole('link', {
      name: /You finished your reviews in Fund 3/,
    });
    expect(done.textContent).not.toContain(
      en.notifications.finishReviewsAction,
    );
  });

  it('renders a decision update under the decision with its author', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            verb: 'decision/update-posted',
            href: '/decisions/neighbourhood-fund?panel=updates',
            snapshot: {
              authorName: 'Ada',
              updateExcerpt: 'The ballot opens on Monday.',
              processName: 'Neighbourhood Fund',
              decisionSlug: 'neighbourhood-fund',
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

    const row = await screen.findByRole('link', {
      name: /Neighbourhood Fund\s*Ada posted an update/,
    });
    expect(row.getAttribute('href')).toBe(
      '/decisions/neighbourhood-fund?panel=updates',
    );
    expect(getRowLines(row).lines).toEqual([
      'Neighbourhood Fund',
      'Ada posted an update',
    ]);
    expect(row.textContent).not.toContain('The ballot opens on Monday.');
  });

  it('renders a phase move with the decision and both phases', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            verb: 'decision/phase-transitioned',
            href: '/decisions/neighbourhood-fund',
            snapshot: {
              processName: 'Neighbourhood Fund',
              fromPhaseName: 'Proposals',
              toPhaseName: 'Voting',
              decisionSlug: 'neighbourhood-fund',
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

    const row = await screen.findByRole('link', {
      name: /Neighbourhood Fund\s*Moved from Proposals to Voting/,
    });
    expect(row.getAttribute('href')).toBe('/decisions/neighbourhood-fund');
  });

  it('renders an advance with the proposal, the phase and the decision', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            verb: 'proposal/advanced',
            href: '/decisions/neighbourhood-fund/proposal/proposal-1',
            snapshot: {
              proposalTitle: 'Shade trees',
              phaseName: 'Voting',
              processName: 'Neighbourhood Fund',
              decisionSlug: 'neighbourhood-fund',
              proposalProfileId: 'proposal-1',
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

    const row = await screen.findByRole('link', {
      name: /Shade trees\s*Advanced to Voting in Neighbourhood Fund/,
    });
    expect(row.getAttribute('href')).toBe(
      '/decisions/neighbourhood-fund/proposal/proposal-1',
    );
  });

  it('renders the results announcement with the decision', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            verb: 'decision/results-notified',
            href: '/decisions/neighbourhood-fund',
            snapshot: {
              processName: 'Neighbourhood Fund',
              phaseName: 'Final',
              decisionSlug: 'neighbourhood-fund',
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

    const row = await screen.findByRole('link', {
      name: /Neighbourhood Fund\s*Results are in/,
    });
    expect(row.getAttribute('href')).toBe('/decisions/neighbourhood-fund');
    expect(getRowLines(row).lines).toEqual([
      'Neighbourhood Fund',
      'Results are in',
    ]);
  });

  it('renders a selection with the awarded amount', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            verb: 'proposal/result-announced',
            href: '/decisions/neighbourhood-fund/proposal/proposal-1',
            snapshot: {
              proposalTitle: 'Shade trees',
              processName: 'Neighbourhood Fund',
              decisionSlug: 'neighbourhood-fund',
              proposalProfileId: 'proposal-1',
              outcome: 'selected',
              amount: 2500,
              currency: 'USD',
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

    const row = await screen.findByRole('link', {
      name: /Shade trees\s*Selected in Neighbourhood Fund and awarded \$2,500/,
    });
    expect(row.getAttribute('href')).toBe(
      '/decisions/neighbourhood-fund/proposal/proposal-1',
    );
  });

  it('renders a selection made without an amount', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            verb: 'proposal/result-announced',
            href: '/decisions/neighbourhood-fund/proposal/proposal-1',
            snapshot: {
              proposalTitle: 'Shade trees',
              processName: 'Neighbourhood Fund',
              decisionSlug: 'neighbourhood-fund',
              proposalProfileId: 'proposal-1',
              outcome: 'selected',
              amount: null,
              currency: 'USD',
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

    const row = await screen.findByRole('link', {
      name: /Shade trees\s*Selected in Neighbourhood Fund(?! and awarded)/,
    });
    expect(row.getAttribute('href')).toBe(
      '/decisions/neighbourhood-fund/proposal/proposal-1',
    );
  });

  it('renders a proposal that was not selected', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            verb: 'proposal/result-announced',
            href: '/decisions/neighbourhood-fund/proposal/proposal-1',
            snapshot: {
              proposalTitle: 'Shade trees',
              processName: 'Neighbourhood Fund',
              decisionSlug: 'neighbourhood-fund',
              proposalProfileId: 'proposal-1',
              outcome: 'notSelected',
              amount: null,
              currency: 'USD',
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

    const row = await screen.findByRole('link', {
      name: /Shade trees\s*Not selected in Neighbourhood Fund/,
    });
    expect(row.getAttribute('href')).toBe(
      '/decisions/neighbourhood-fund/proposal/proposal-1',
    );
  });

  it('renders a flagged proposal with its title', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            verb: 'content/flagged',
            href: '/decisions/neighbourhood-fund/proposal/proposal-1',
            snapshot: {
              contentType: 'proposal',
              label: 'Shade trees',
              decisionSlug: 'neighbourhood-fund',
              proposalProfileId: 'proposal-1',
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

    const row = await screen.findByRole('link', {
      name: /Common moderation\s*Your proposal Shade trees was flagged and is hidden/,
    });
    expect(row.getAttribute('href')).toBe(
      '/decisions/neighbourhood-fund/proposal/proposal-1',
    );
    expect(getRowLines(row).lines).toEqual([
      en.notifications.moderationSubject,
      'Your proposal Shade trees was flagged and is hidden',
    ]);
  });

  it('renders a flagged comment without its excerpt', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            verb: 'content/flagged',
            href: null,
            snapshot: {
              contentType: 'comment',
              label: 'Love this',
              decisionSlug: null,
              proposalProfileId: null,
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

    expect(getRowLines(await screen.findByRole('listitem')).lines).toEqual([
      en.notifications.moderationSubject,
      'Your comment was flagged and is hidden',
    ]);
  });

  it('renders a flagged account', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            verb: 'content/flagged',
            href: null,
            snapshot: {
              contentType: 'account',
              label: null,
              decisionSlug: null,
              proposalProfileId: null,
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

    expect(
      await screen.findByText(/Your account was flagged and is hidden/),
    ).toBeTruthy();
  });

  const inviteNotification = (resolvedAt: string | null) => ({
    ...readNotification(1),
    verb: 'profile/invited',
    category: 'relationshipRequests',
    actionRequired: true,
    resolvedAt,
    href: null,
    snapshot: {
      inviteId: '5f1c3a52-6d0e-4b7a-9c1f-2a8e4d6b7c90',
      inviterName: 'Ada',
      profileName: 'Neighbourhood Fund',
    },
  });

  it('answers a pending invite from its row', async () => {
    listQuery.mockReturnValue([{ items: [inviteNotification(null)] }]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    expect(getRowLines(await screen.findByRole('listitem')).lines).toEqual([
      'Ada',
      'Invited you to join Neighbourhood Fund',
      `${en.Decline}${en.Accept}`,
    ]);
    fireEvent.click(screen.getByRole('button', { name: en.Accept }));
    fireEvent.click(screen.getByRole('button', { name: en.Decline }));

    expect(acceptInviteMutate).toHaveBeenCalledWith(
      { inviteId: '5f1c3a52-6d0e-4b7a-9c1f-2a8e4d6b7c90' },
      expect.anything(),
    );
    expect(declineInviteMutate).toHaveBeenCalledWith(
      { inviteId: '5f1c3a52-6d0e-4b7a-9c1f-2a8e4d6b7c90' },
      expect.anything(),
    );
  });

  it('refreshes the decision list once an invite is accepted', async () => {
    listQuery.mockReturnValue([{ items: [inviteNotification(null)] }]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);
    acceptInviteMutate.mockImplementationOnce(
      (_input: unknown, options: { onSuccess: () => void }) =>
        options.onSuccess(),
    );

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );
    fireEvent.click(await screen.findByRole('button', { name: en.Accept }));

    expect(invalidateDecisionProfiles).toHaveBeenCalled();
  });

  it('leaves the bell to its channel once an invite is answered', async () => {
    listQuery.mockReturnValue([{ items: [inviteNotification(null)] }]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);
    const answer = (_input: unknown, options: { onSuccess: () => void }) =>
      options.onSuccess();
    acceptInviteMutate.mockImplementationOnce(answer);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );
    fireEvent.click(await screen.findByRole('button', { name: en.Accept }));

    expect(invalidateUserInvites).toHaveBeenCalledTimes(1);
    expect(invalidateNotifications).not.toHaveBeenCalled();
  });

  it('puts Decline before Accept on a pending invite', async () => {
    listQuery.mockReturnValue([{ items: [inviteNotification(null)] }]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    const row = await screen.findByRole('listitem');
    const labels = within(row)
      .getAllByRole('button')
      .map((button) => button.textContent);
    expect(labels).toEqual([en.Decline, en.Accept]);
  });

  it.each([
    {
      answer: 'accept',
      label: en.Accept,
      text: 'You joined Neighbourhood Fund.',
    },
    {
      answer: 'decline',
      label: en.Decline,
      text: 'Declined. You will not join Neighbourhood Fund.',
    },
  ])('confirms an invite in its row on $answer', async ({ label, text }) => {
    listQuery.mockReturnValue([{ items: [inviteNotification(null)] }]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);
    const answer = (_input: unknown, options: { onSuccess: () => void }) =>
      options.onSuccess();
    acceptInviteMutate.mockImplementationOnce(answer);
    declineInviteMutate.mockImplementationOnce(answer);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );
    fireEvent.click(await screen.findByRole('button', { name: label }));

    const row = screen.getByRole('listitem');
    expect(row.textContent).toContain(text);
    expect(within(row).queryByRole('button')).toBeNull();
  });

  it('announces an invite confirmation through a polite live region', async () => {
    listQuery.mockReturnValue([{ items: [inviteNotification(null)] }]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);
    declineInviteMutate.mockImplementationOnce(
      (_input: unknown, options: { onSuccess: () => void }) =>
        options.onSuccess(),
    );

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );
    const decline = await screen.findByRole('button', { name: en.Decline });
    const region = decline.closest('[aria-live="polite"]');
    expect(region).not.toBeNull();

    fireEvent.click(decline);

    expect(region?.textContent).toContain(
      'Declined. You will not join Neighbourhood Fund.',
    );
  });

  it('holds the accept highlight for 2.5 seconds, then keeps the confirmation', async () => {
    listQuery.mockReturnValue([{ items: [inviteNotification(null)] }]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);
    acceptInviteMutate.mockImplementationOnce(
      (_input: unknown, options: { onSuccess: () => void }) =>
        options.onSuccess(),
    );

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );
    const accept = await screen.findByRole('button', { name: en.Accept });
    vi.useFakeTimers();
    try {
      fireEvent.click(accept);
      const row = screen.getByRole('listitem');
      const fresh = () => row.querySelector('[data-fresh="true"]');
      expect(fresh()).not.toBeNull();

      act(() => vi.advanceTimersByTime(2499));
      expect(fresh()).not.toBeNull();

      act(() => vi.advanceTimersByTime(1));
      expect(fresh()).toBeNull();
      expect(row.textContent).toContain('You joined Neighbourhood Fund.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('offers no answer once the invite is resolved', async () => {
    listQuery.mockReturnValue([
      { items: [inviteNotification('2026-01-02T09:00:00.000Z')] },
    ]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    expect(getRowLines(await screen.findByRole('listitem')).lines).toEqual([
      'Ada',
      'Invited you to join Neighbourhood Fund',
    ]);
    expect(screen.queryByRole('button', { name: en.Accept })).toBeNull();
  });

  it('renders a follow of a proposal and links to it', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            verb: 'proposal/followed',
            category: 'thingsYouFollow',
            href: '/decisions/neighbourhood-fund/proposal/proposal-1',
            snapshot: {
              followerName: 'Ada',
              proposalTitle: 'Shade trees',
              decisionSlug: 'neighbourhood-fund',
              proposalProfileId: 'proposal-1',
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

    const row = await screen.findByRole('link', {
      name: /Ada\s*Followed your proposal Shade trees/,
    });
    expect(row.getAttribute('href')).toBe(
      '/decisions/neighbourhood-fund/proposal/proposal-1',
    );
  });

  it('renders a follow of the reader and links to the follower', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            verb: 'profile/followed',
            category: 'thingsYouFollow',
            href: '/profile/ada',
            snapshot: {
              followerName: 'Ada',
              followerSlug: 'ada',
              followedOrgName: null,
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

    const row = await screen.findByRole('link', {
      name: /Ada\s*Followed you/,
    });
    expect(row.getAttribute('href')).toBe('/profile/ada');
  });

  it('renders a follow of an org with the org name', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            verb: 'profile/followed',
            category: 'thingsYouFollow',
            href: '/profile/ada',
            snapshot: {
              followerName: 'Ada',
              followerSlug: 'ada',
              followedOrgName: 'Tree Trust',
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

    expect(
      await screen.findByRole('link', { name: /Ada\s*Followed Tree Trust/ }),
    ).toBeTruthy();
  });

  it('renders a join of a decision and links to it', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            verb: 'decision/joined',
            category: 'relationshipRequests',
            href: '/decisions/neighbourhood-fund',
            snapshot: {
              joinerName: 'Ada',
              processName: 'Neighbourhood fund',
              decisionSlug: 'neighbourhood-fund',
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

    const row = await screen.findByRole('link', {
      name: /Ada\s*Joined Neighbourhood fund/,
    });
    expect(row.getAttribute('href')).toBe('/decisions/neighbourhood-fund');
  });

  it('renders a submission with the proposal and the decision', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            verb: 'proposal/submitted',
            href: '/decisions/neighbourhood-fund/proposal/proposal-1',
            snapshot: {
              proposalTitle: 'Shade trees',
              processName: 'Neighbourhood Fund',
              decisionSlug: 'neighbourhood-fund',
              proposalProfileId: 'proposal-1',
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

    const row = await screen.findByRole('link', {
      name: /Shade trees\s*Submitted to Neighbourhood Fund/,
    });
    expect(row.getAttribute('href')).toBe(
      '/decisions/neighbourhood-fund/proposal/proposal-1',
    );
  });

  it('renders a rejection with its reason and without its note', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            verb: 'proposal/rejected',
            href: '/decisions/neighbourhood-fund/proposal/proposal-1',
            snapshot: {
              proposalTitle: 'Shade trees',
              processName: 'Neighbourhood Fund',
              decisionSlug: 'neighbourhood-fund',
              proposalProfileId: 'proposal-1',
              reason: 'off-topic',
              noteExcerpt: 'Resubmit it in the mobility round.',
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

    const row = await screen.findByRole('link', {
      name: /Shade trees\s*Did not advance in Neighbourhood Fund/,
    });
    expect(row.getAttribute('href')).toBe(
      '/decisions/neighbourhood-fund/proposal/proposal-1',
    );
    expect(getRowLines(row).lines).toEqual([
      'Shade trees',
      'Did not advance in Neighbourhood Fund',
      en.notifications.rejectionOffTopicReason,
    ]);
    expect(row.textContent).not.toContain('Resubmit it in the mobility round.');
  });

  it('renders a merge in the words of each side', async () => {
    const merge = (index: number, audience: string) => ({
      ...readNotification(index),
      verb: 'proposal/merged',
      href: '/decisions/neighbourhood-fund/proposal/proposal-2',
      snapshot: {
        audience,
        sourceTitle: 'Shade trees',
        targetTitle: 'Riverside greening',
        processName: 'Neighbourhood Fund',
        decisionSlug: 'neighbourhood-fund',
        targetProposalProfileId: 'proposal-2',
      },
    });
    listQuery.mockReturnValue([
      { items: [merge(1, 'source'), merge(2, 'target')] },
    ]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    const source = await screen.findByRole('link', {
      name: /^Shade trees\s*Merged into Riverside greening/,
    });
    expect(source.getAttribute('href')).toBe(
      '/decisions/neighbourhood-fund/proposal/proposal-2',
    );
    expect(
      screen.getByRole('link', {
        name: /Shade trees\s*Merged into your proposal Riverside greening/,
      }),
    ).toBeTruthy();
  });

  it('shows the actor avatar on a row that names its actor', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            actor: {
              id: 'actor-1',
              name: 'Grace',
              avatarImage: { id: 'image-1', name: 'avatars/grace.png' },
            },
          },
          readNotification(2),
        ],
      },
    ]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    const [withActor, withoutActor] = await screen.findAllByRole('listitem');
    const avatar = withActor!.querySelector('[data-slot="avatar"]');
    expect(avatar?.textContent).toBe('G');
    expect(withoutActor!.querySelector('[data-slot="avatar"]')).toBeNull();
  });

  it('shows the decision cover or the profile logo on a row with no actor', async () => {
    listQuery.mockReturnValue([
      {
        items: [
          {
            ...readNotification(1),
            subjectImage: {
              kind: 'cover',
              image: { id: 'image-1', name: 'covers/fund.png' },
            },
          },
          {
            ...readNotification(2),
            subjectImage: {
              kind: 'logo',
              image: { id: 'image-2', name: 'logos/org.png' },
            },
          },
          readNotification(3),
        ],
      },
    ]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    const [withCover, withLogo, withNeither] =
      await screen.findAllByRole('listitem');
    const cover = withCover!.querySelector('[data-slot="avatar"]');
    const logo = withLogo!.querySelector('[data-slot="avatar"]');
    expect(cover?.className).toContain('rounded-sm');
    expect(cover?.getAttribute('aria-hidden')).toBe('true');
    expect(logo?.className).toContain('rounded-full');
    expect(logo?.getAttribute('aria-hidden')).toBe('true');
    expect(withNeither!.querySelector('[data-slot="avatar"]')).toBeNull();
    expect(withNeither!.querySelector('[aria-hidden] svg')).toBeTruthy();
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

    const row = await screen.findByRole('listitem');
    expect(getRowLines(row).lines).toEqual(['Ada', 'Commented on Proposal 1']);
    expect(within(row).queryByRole('link')).toBeNull();
  });

  it('tells a screen reader which rows are unread', async () => {
    listQuery.mockReturnValue([
      {
        items: [{ ...readNotification(1), readAt: null }, readNotification(2)],
      },
    ]);
    unreadCountQuery.mockReturnValue([{ count: 1 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );

    const unreadLink = await screen.findByRole('link', { name: /Proposal 1/ });
    const readLink = screen.getByRole('link', { name: /Proposal 2/ });
    expect(unreadLink.textContent).toContain(en.notifications.unreadRowLabel);
    expect(readLink.textContent).not.toContain(en.notifications.unreadRowLabel);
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

  it('links to the notifications page and closes the popover', async () => {
    listQuery.mockReturnValue([{ items: [readNotification(1)] }]);
    unreadCountQuery.mockReturnValue([{ count: 0 }]);

    renderMenu();
    fireEvent.click(
      screen.getByRole('button', { name: en.notifications.openLabel }),
    );
    const seeAll = await screen.findByRole('link', {
      name: en.notifications.seeAllAction,
    });

    expect(seeAll.getAttribute('href')).toBe('/notifications');
    fireEvent.click(seeAll);
    await act(async () => {});
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
