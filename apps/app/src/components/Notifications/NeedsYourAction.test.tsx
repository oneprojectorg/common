// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { NeedsYourAction } from './NeedsYourAction';

const { summaryQueries, flagStatus } = vi.hoisted(() => ({
  summaryQueries: vi.fn(),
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
    useUtils: () => ({
      account: { listUserInvites: { invalidate: vi.fn() } },
      decision: { listDecisionProfiles: { invalidate: vi.fn() } },
    }),
    useSuspenseQueries: () => summaryQueries(),
    profile: {
      acceptInvite: {
        useMutation: () => ({ mutate: vi.fn(), isPending: false }),
      },
      declineInvite: {
        useMutation: () => ({ mutate: vi.fn(), isPending: false }),
      },
    },
    notifications: {
      markRead: { useMutation: () => ({ mutate: vi.fn() }) },
    },
  },
}));

const actionNotification = (index: number) => ({
  id: `00000000-0000-4000-8000-00000000000${index}`,
  category: 'proposalsAndComments',
  actionRequired: true,
  seenAt: null,
  readAt: null,
  resolvedAt: null,
  createdAt: '2026-12-15T09:00:00.000Z',
  verb: 'review/revision-requested',
  href: `/decisions/a-decision/proposal/profile-${index}`,
  snapshot: {
    proposalTitle: `Proposal ${index}`,
    processName: 'A process',
    decisionSlug: 'a-decision',
    proposalProfileId: `profile-${index}`,
  },
  activity: {
    id: `activity-${index}`,
    actorId: null,
    objectType: 'proposal',
    objectId: `proposal-${index}`,
    targetType: 'proposal',
    targetId: `proposal-${index}`,
    createdAt: '2026-12-15T09:00:00.000Z',
  },
  actor: null,
  subjectImage: null,
});

const setActions = (count: number, shown = Math.min(count, 3)) => {
  summaryQueries.mockReturnValue([
    [
      { count },
      {
        items: Array.from({ length: shown }, (_, index) =>
          actionNotification(index + 1),
        ),
        next: null,
      },
    ],
  ]);
};

const renderSection = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <NeedsYourAction />
    </NextIntlClientProvider>,
  );

describe('NeedsYourAction', () => {
  beforeEach(() => {
    flagStatus.mockReturnValue(true);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('lists the notifications that need action under a counted heading', () => {
    setActions(2);
    renderSection();

    const heading = screen.getByRole('heading', { name: 'Needs your action' });
    expect(heading.parentElement?.textContent).toBe('Needs your action2');
    expect(
      within(screen.getByRole('list')).getAllByRole('listitem'),
    ).toHaveLength(2);
  });

  it('renders nothing when no notification needs action', () => {
    setActions(0);
    const { container } = renderSection();

    expect(container.textContent).toBe('');
  });

  it('links to the Needs action tab only when more than three need action', () => {
    setActions(3);
    renderSection();
    expect(screen.queryByRole('link', { name: 'See all' })).toBeNull();
    cleanup();

    setActions(5);
    renderSection();
    expect(
      screen.getByRole('link', { name: 'See all' }).getAttribute('href'),
    ).toBe('/notifications?tab=action');
  });

  it('renders nothing while the notifications flag is off or unknown', () => {
    setActions(2);
    flagStatus.mockReturnValue(false);
    const { container, rerender } = renderSection();
    expect(container.textContent).toBe('');

    flagStatus.mockReturnValue(undefined);
    rerender(
      <NextIntlClientProvider locale="en" messages={en}>
        <NeedsYourAction />
      </NextIntlClientProvider>,
    );
    expect(container.textContent).toBe('');
  });
});
