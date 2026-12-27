// @vitest-environment jsdom
import { EntityType, type ListedProject } from '@op/api/encoders';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type * as React from 'react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import messages from '../../../lib/i18n/dictionaries/en.json';
import { statusFixture } from '../ProjectPage/projectFixture';
import { ProjectLastUpdated } from './ProjectLastUpdated';
import { ProjectListItem } from './ProjectListItem';
import {
  ProjectStewardNamesLine,
  ProjectStewardsLine,
} from './ProjectStewardsLine';

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: (props: React.ComponentProps<'a'>) => <a {...props} />,
}));

const project: ListedProject = {
  id: '00000000-0000-4000-8000-000000000001',
  profileId: '00000000-0000-4000-8000-000000000002',
  processInstanceId: null,
  name: 'Community garden',
  slug: 'community-garden',
  description: 'Raised beds for the neighbourhood',
  website: null,
  headerImage: null,
  location: null,
  stewards: [],
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  status: statusFixture('not_started'),
  onHold: false,
  statusUpdatedAt: null,
  updateCadence: null,
  nextUpdateDueOn: null,
  isUpdateOverdue: false,
  lastUpdatedAt: null,
  proposalCount: 0,
  amount: null,
  categories: [],
};

const steward = (
  id: string,
  name: string,
): ListedProject['stewards'][number] => ({
  id,
  name,
  slug: id,
  type: EntityType.ORG,
  bio: null,
  avatarImage: null,
  acceptedAt: '2026-12-01T10:00:00.000Z',
});

const renderWithIntl = (children: ReactNode) =>
  render(
    <NextIntlClientProvider
      locale="en"
      messages={messages}
      now={new Date('2026-12-19T12:00:00Z')}
      timeZone="UTC"
    >
      {children}
    </NextIntlClientProvider>,
  );

afterEach(cleanup);

describe('ProjectListItem', () => {
  it('links the whole card to the project page', () => {
    renderWithIntl(<ProjectListItem project={project} />);

    expect(screen.getByRole('link')).toHaveProperty(
      'href',
      expect.stringMatching(/\/projects\/community-garden$/),
    );
    expect(
      screen.getByRole('heading', { name: 'Community garden' }),
    ).toBeTruthy();
  });

  it('shows the description, the default status, the origin, and that no update was posted', () => {
    renderWithIntl(<ProjectListItem project={project} />);

    expect(screen.getByText('Raised beds for the neighbourhood')).toBeTruthy();
    expect(screen.getByText('Not started')).toBeTruthy();
    expect(screen.getByText('No updates yet')).toBeTruthy();
    expect(screen.queryByText(/Last updated/)).toBeNull();
    expect(screen.getByText('Not from a decision process')).toBeTruthy();
    expect(screen.queryByText(/Stewarded by/)).toBeNull();
  });

  it('shows when the newest update was posted', () => {
    renderWithIntl(
      <ProjectListItem
        project={{ ...project, lastUpdatedAt: '2026-12-01T10:00:00Z' }}
      />,
    );

    expect(screen.getByText('Last updated Dec 1')).toBeTruthy();
    expect(screen.queryByText('No updates yet')).toBeNull();
  });

  it('omits the description when it is empty', () => {
    renderWithIntl(
      <ProjectListItem project={{ ...project, description: '' }} />,
    );

    expect(screen.queryByText('Raised beds for the neighbourhood')).toBeNull();
  });

  it('omits the origin line for a project from a decision process', () => {
    renderWithIntl(
      <ProjectListItem
        project={{
          ...project,
          processInstanceId: '00000000-0000-4000-8000-000000000003',
        }}
      />,
    );

    expect(screen.queryByText('Not from a decision process')).toBeNull();
  });

  it('names the stewards of the project', () => {
    renderWithIntl(
      <ProjectListItem
        project={{
          ...project,
          stewards: [steward('a', 'Garden Trust')],
        }}
      />,
    );

    expect(screen.getByText(/Stewarded by/).textContent).toBe(
      'Stewarded by Garden Trust',
    );
  });
});

describe('ProjectStewardsLine', () => {
  it('renders nothing for an empty list', () => {
    const { container } = renderWithIntl(<ProjectStewardsLine stewards={[]} />);

    expect(container.textContent).toBe('');
  });

  it('names two stewards with the avatar of the first one only', () => {
    const { container } = renderWithIntl(
      <ProjectStewardsLine
        stewards={[steward('a', 'Garden Trust'), steward('b', 'Food Bank')]}
      />,
    );

    expect(screen.getByText(/Stewarded by/).textContent).toBe(
      'Stewarded by Garden Trust and Food Bank',
    );
    expect(container.querySelectorAll('[data-slot="avatar"]')).toHaveLength(1);
  });

  it('names every steward of a longer list with one avatar', () => {
    const { container } = renderWithIntl(
      <ProjectStewardsLine
        stewards={[
          steward('a', 'Garden Trust'),
          steward('b', 'Food Bank'),
          steward('c', 'Tool Library'),
          steward('d', 'Youth Club'),
        ]}
      />,
    );

    expect(container.querySelectorAll('[data-slot="avatar"]')).toHaveLength(1);
    expect(screen.getByText(/Stewarded by/).textContent).toBe(
      'Stewarded by Garden Trust, Food Bank, Tool Library, and Youth Club',
    );
  });
});

describe('ProjectStewardNamesLine', () => {
  it('names the stewards without a lead-in', () => {
    renderWithIntl(
      <ProjectStewardNamesLine
        stewards={[steward('a', 'Garden Trust'), steward('b', 'Food Bank')]}
      />,
    );

    expect(screen.getByText('Garden Trust').parentElement?.textContent).toBe(
      'Garden Trust and Food Bank',
    );
  });
});

describe('ProjectLastUpdated', () => {
  it('shows the date of the last update, with the year only for another year', () => {
    renderWithIntl(
      <>
        <ProjectLastUpdated lastUpdatedAt="2026-12-01T10:00:00Z" />
        <ProjectLastUpdated lastUpdatedAt="2025-03-04T10:00:00Z" />
      </>,
    );

    expect(screen.getByText('Last updated Dec 1')).toBeTruthy();
    expect(screen.getByText('Last updated Mar 4, 2025')).toBeTruthy();
  });

  it('says that no update was posted', () => {
    renderWithIntl(<ProjectLastUpdated lastUpdatedAt={null} />);

    expect(screen.getByText('No updates yet')).toBeTruthy();
  });
});
