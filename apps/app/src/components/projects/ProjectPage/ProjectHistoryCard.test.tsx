// @vitest-environment jsdom
import type { ProjectHistoryEvent } from '@op/api/encoders';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { ProjectHistoryCard, type ProjectOrigin } from './ProjectHistoryCard';
import { statusFixture } from './projectFixture';

const { listHistory } = vi.hoisted(() => ({ listHistory: vi.fn() }));

vi.mock('@op/api/client', async () => {
  const { useSuspenseInfiniteQuery } = await import('@tanstack/react-query');

  return {
    trpc: {
      projects: {
        listHistory: {
          useSuspenseInfiniteQuery: (input: { projectId: string }) => {
            const query = useSuspenseInfiniteQuery({
              queryKey: ['listHistory', input],
              queryFn: () => listHistory(input),
              initialPageParam: null,
              getNextPageParam: () => null,
              retry: false,
            });

            return [query.data, query];
          },
        },
      },
    },
  };
});

vi.mock('@op/hooks', () => ({
  useInfiniteScroll: () => ({ ref: vi.fn(), shouldShowTrigger: false }),
}));

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: (props: ComponentProps<'a'>) => <a {...props} />,
}));

const organization = {
  id: 'profile-organization',
  name: 'Tree Builders',
  slug: 'tree-builders',
  type: 'org',
  avatarImage: null,
};

const coOrganization = {
  id: 'profile-co-organization',
  name: 'River Keepers',
  slug: 'river-keepers',
  type: 'org',
  avatarImage: null,
};

const origin: ProjectOrigin = {
  process: {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Community Budget',
    slug: 'community-budget',
    isRunByOrganization: true,
  },
  proposals: [],
};

const person = {
  id: 'profile-person',
  name: 'Sam Rivera',
  slug: 'sam-rivera',
  type: 'individual',
  avatarImage: null,
};

const event = (
  overrides: Partial<ProjectHistoryEvent> & Pick<ProjectHistoryEvent, 'type'>,
): ProjectHistoryEvent => ({
  id: `${overrides.type}-${Math.random()}`,
  occurredAt: '2026-03-04T10:00:00.000Z',
  profile: null,
  stewards: [],
  status: null,
  note: null,
  ...overrides,
});

const renderCard = async ({
  events,
  isFromScratch = true,
  projectOrigin,
}: {
  events: ProjectHistoryEvent[];
  isFromScratch?: boolean;
  projectOrigin?: ProjectOrigin;
}) => {
  listHistory.mockResolvedValue({ items: events, next: null });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider
        locale="en"
        messages={en}
        timeZone="UTC"
        now={new Date('2026-12-19T12:00:00.000Z')}
      >
        <ProjectHistoryCard
          projectId="project-1"
          isFromScratch={isFromScratch}
          origin={projectOrigin}
        />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );

  // The skeleton rows are list items with no text.
  return waitFor(() => {
    const rows = screen.getAllByRole('listitem');
    expect(rows[0]?.textContent).not.toBe('');
    return rows;
  });
};

const rowAt = (rows: HTMLElement[], index: number) => {
  const row = rows[index];
  if (!row) {
    throw new Error(`No row ${index}`);
  }
  return row;
};

afterEach(() => {
  cleanup();
  listHistory.mockReset();
});

describe('ProjectHistoryCard', () => {
  it('words each event type and links the organization or person', async () => {
    const rows = await renderCard({
      events: [
        event({ type: 'restored', profile: person }),
        event({ type: 'archived', profile: organization }),
        event({
          type: 'status_changed',
          profile: person,
          status: statusFixture('complete'),
        }),
        event({ type: 'steward_joined', profile: organization }),
        event({ type: 'steward_added', profile: organization }),
        event({ type: 'created' }),
      ],
    });

    expect(rows.map((row) => row.querySelector('p')?.textContent)).toEqual([
      'Sam Rivera restored this project',
      'Tree Builders archived this project',
      'Sam Rivera moved this to Complete',
      'Tree Builders joined as a steward',
      'Tree Builders was asked to steward this project',
      'Created',
    ]);
    expect(
      within(rowAt(rows, 0))
        .getByRole('link', { name: 'Sam Rivera' })
        .getAttribute('href'),
    ).toBe('/profile/sam-rivera');
    expect(
      within(rowAt(rows, 1))
        .getByRole('link', { name: 'Tree Builders' })
        .getAttribute('href'),
    ).toBe('/org/tree-builders');
  });

  it('says a removed steward is no longer one, with its name isolated in a link', async () => {
    const rows = await renderCard({
      events: [
        event({ type: 'steward_removed', profile: organization }),
        event({ type: 'steward_removed' }),
      ],
    });

    expect(rows).toHaveLength(1);
    const row = rowAt(rows, 0);
    expect(row.querySelector('p')?.textContent).toBe(
      'Tree Builders is no longer a steward',
    );
    const link = within(row).getByRole('link', { name: 'Tree Builders' });
    expect(link.getAttribute('href')).toBe('/org/tree-builders');
    expect(link.querySelector('bdi')?.textContent).toBe('Tree Builders');
    expect(row.textContent).toContain('Mar 4');
  });

  it('words a status event whose profile is gone without an actor', async () => {
    const rows = await renderCard({
      events: [
        event({ type: 'restored' }),
        event({ type: 'archived' }),
        event({ type: 'status_changed', status: statusFixture('in_progress') }),
      ],
    });

    expect(rows.map((row) => row.querySelector('p')?.textContent)).toEqual([
      'Project restored',
      'Project archived',
      'Moved to In progress',
    ]);
  });

  it('dates each row, and says a project from scratch did not come from a process', async () => {
    const rows = await renderCard({
      events: [
        event({ type: 'steward_joined', profile: organization }),
        event({ type: 'created', occurredAt: '2025-11-02T10:00:00.000Z' }),
      ],
    });

    expect(rowAt(rows, 0).textContent).toContain('Mar 4');
    expect(rowAt(rows, 1).textContent).toContain(
      'Nov 2, 2025 · Not from a decision process',
    );
  });

  it('shows only the date on the created row of a project from a process', async () => {
    const rows = await renderCard({
      events: [event({ type: 'created' })],
      isFromScratch: false,
    });

    expect(rowAt(rows, 0).textContent).toContain('Mar 4');
    expect(rowAt(rows, 0).textContent).not.toContain(
      'Not from a decision process',
    );
  });

  it('shows the reason of an archive under its row, and none when it is gone', async () => {
    const rows = await renderCard({
      events: [
        event({
          type: 'archived',
          profile: organization,
          note: 'The garden closed for the winter.',
        }),
        event({ type: 'archived', profile: organization }),
      ],
    });

    const reason = within(rowAt(rows, 0)).getByText(
      'The garden closed for the winter.',
    );
    expect(reason.getAttribute('dir')).toBe('auto');
    expect(rowAt(rows, 1).querySelectorAll('p')).toHaveLength(2);
  });

  it('names the organizations that created the project, each as a link', async () => {
    const rows = await renderCard({
      events: [
        event({ type: 'created', profile: person, stewards: [organization] }),
        event({
          type: 'created',
          profile: person,
          stewards: [organization, coOrganization],
        }),
      ],
    });

    expect(rows.map((row) => row.querySelector('p')?.textContent)).toEqual([
      'Created by Tree Builders',
      'Created by Tree Builders and River Keepers',
    ]);
    expect(
      within(rowAt(rows, 1))
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/org/tree-builders', '/org/river-keepers']);
  });

  it('names the organization that ran the process on a project from a proposal, and the person when it is gone', async () => {
    const rows = await renderCard({
      events: [
        event({ type: 'created', profile: person, stewards: [organization] }),
        event({ type: 'created', profile: person }),
        event({ type: 'created' }),
      ],
      isFromScratch: false,
      projectOrigin: origin,
    });

    expect(rows.map((row) => row.querySelector('p')?.textContent)).toEqual([
      'Turned into a project by Tree Builders, which ran the process',
      'Turned into a project by Sam Rivera',
      'Turned into a project',
    ]);
    expect(
      within(rowAt(rows, 0))
        .getByRole('link', { name: 'Tree Builders' })
        .getAttribute('href'),
    ).toBe('/org/tree-builders');
  });

  it('does not say the steward ran the process when a person runs it', async () => {
    const rows = await renderCard({
      events: [
        event({ type: 'created', profile: person, stewards: [organization] }),
      ],
      isFromScratch: false,
      projectOrigin: {
        ...origin,
        process: { ...origin.process, isRunByOrganization: false },
      },
    });

    expect(rows.map((row) => row.querySelector('p')?.textContent)).toEqual([
      'Turned into a project by Tree Builders',
    ]);
  });

  it('names the person who created the project when no creating organization is left, and says only Created when that is not known', async () => {
    const rows = await renderCard({
      events: [
        event({ type: 'created', profile: person }),
        event({ type: 'created' }),
      ],
    });

    expect(rows.map((row) => row.querySelector('p')?.textContent)).toEqual([
      'Created by Sam Rivera',
      'Created',
    ]);
    expect(
      within(rowAt(rows, 0))
        .getByRole('link', { name: 'Sam Rivera' })
        .getAttribute('href'),
    ).toBe('/profile/sam-rivera');
  });
});
