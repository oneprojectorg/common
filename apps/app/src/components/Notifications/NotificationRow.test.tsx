// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { NotificationItems } from './NotificationRow';

const { markReadMutate } = vi.hoisted(() => ({ markReadMutate: vi.fn() }));

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: (props: React.ComponentProps<'a'>) => <a {...props} />,
}));
vi.mock('@op/api/client', () => ({
  trpc: {
    notifications: {
      markRead: { useMutation: () => ({ mutate: markReadMutate }) },
    },
  },
}));

const face = (id: string, name: string) => ({ id, name, avatarImage: null });

const comment = (
  group: {
    ids: string[];
    actorCount: number;
    faces: ReturnType<typeof face>[];
  } | null,
) => ({
  id: 'n3',
  category: 'proposalsAndComments' as const,
  actionRequired: false,
  seenAt: null,
  readAt: null,
  resolvedAt: null,
  createdAt: '2026-12-15T09:00:00.000Z',
  verb: 'proposalComment/posted' as const,
  href: '/decisions/fund/proposal/p1',
  snapshot: {
    commenterName: 'Noah Park',
    proposalTitle: 'Fix it Jesus',
    processName: 'A process',
    decisionSlug: 'fund',
    proposalProfileId: 'p1',
    commentExcerpt: 'Nice',
  },
  activity: {
    id: 'a3',
    actorId: 'noah',
    objectType: 'post',
    objectId: 'post-3',
    targetType: 'proposal',
    targetId: 'proposal-1',
    createdAt: '2026-12-15T09:00:00.000Z',
  },
  actor: face('noah', 'Noah Park'),
  subjectImage: null,
  group,
});

const renderRows = (items: ReturnType<typeof comment>[]) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <NotificationItems items={items} variant="wide" />
    </NextIntlClientProvider>,
  );

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('NotificationItems groups', () => {
  it('names the newest actor and counts the others', () => {
    renderRows([
      comment({
        ids: ['n3', 'n2', 'n1'],
        actorCount: 3,
        faces: [face('noah', 'Noah Park'), face('dana', 'Dana Okafor')],
      }),
    ]);

    expect(screen.getByText('Noah Park and 2 others')).toBeTruthy();
  });

  it('shows the two newest faces of a group, and one face otherwise', () => {
    const { container } = renderRows([
      comment({
        ids: ['n3', 'n2', 'n1'],
        actorCount: 3,
        faces: [face('noah', 'Noah Park'), face('dana', 'Dana Okafor')],
      }),
    ]);

    expect(
      [...container.querySelectorAll('[data-slot="avatar"]')].map(
        (avatar) => avatar.textContent,
      ),
    ).toEqual(['N', 'D']);
    cleanup();

    const single = renderRows([comment(null)]);
    expect(
      single.container.querySelectorAll('[data-slot="avatar"]'),
    ).toHaveLength(1);
  });

  it('says one other, not one others', () => {
    renderRows([
      comment({
        ids: ['n3', 'n2'],
        actorCount: 2,
        faces: [face('noah', 'Noah Park'), face('dana', 'Dana Okafor')],
      }),
    ]);

    expect(screen.getByText('Noah Park and 1 other')).toBeTruthy();
  });

  it('keeps the plain name for one actor who commented twice', () => {
    renderRows([
      comment({
        ids: ['n3', 'n2'],
        actorCount: 1,
        faces: [face('noah', 'Noah Park')],
      }),
    ]);

    expect(screen.getByText('Noah Park')).toBeTruthy();
  });

  it('marks every row of the group read when it is opened', () => {
    renderRows([
      comment({
        ids: ['n3', 'n2', 'n1'],
        actorCount: 3,
        faces: [face('noah', 'Noah Park'), face('dana', 'Dana Okafor')],
      }),
    ]);

    fireEvent.click(screen.getByRole('link'));

    expect(markReadMutate).toHaveBeenCalledWith({ ids: ['n3', 'n2', 'n1'] });
  });

  it('marks a single row read by its own id', () => {
    renderRows([comment(null)]);

    fireEvent.click(screen.getByRole('link'));

    expect(markReadMutate).toHaveBeenCalledWith({ ids: ['n3'] });
  });
});
