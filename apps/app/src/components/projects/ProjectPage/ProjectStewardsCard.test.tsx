// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type * as React from 'react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import type { ProjectSteward } from './ProjectStewardLink';
import { ProjectStewardsCard } from './ProjectStewardsCard';

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: (props: React.ComponentProps<'a'>) => <a {...props} />,
}));

vi.mock('posthog-js/react', () => ({
  usePostHog: () => ({ capture: vi.fn() }),
}));

const steward = (name: string, bio: string | null = null): ProjectSteward => ({
  id: `id-${name}`,
  name,
  slug: name.toLowerCase().replaceAll(' ', '-'),
  bio,
  avatarImage: null,
});

const renderWithIntl = (children: ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      {children}
    </NextIntlClientProvider>,
  );

afterEach(cleanup);

describe('ProjectStewardsCard', () => {
  it('links each steward to its organization page', () => {
    renderWithIntl(
      <ProjectStewardsCard
        stewards={[steward('Garden Trust'), steward('Food Bank')]}
        pending={[]}
        canEdit={false}
        canStartEditing
      />,
    );

    expect(
      screen.getByRole('link', { name: 'Garden Trust' }).getAttribute('href'),
    ).toBe('/org/garden-trust');
    expect(
      screen.getByRole('link', { name: 'Food Bank' }).getAttribute('href'),
    ).toBe('/org/food-bank');
  });

  it("shows each steward's one-line description on one truncated line", () => {
    renderWithIntl(
      <ProjectStewardsCard
        stewards={[
          steward('Garden Trust', 'Plants trees.'),
          steward('Food Bank'),
        ]}
        pending={[]}
        canEdit={false}
        canStartEditing
      />,
    );

    const description = screen.getByText('Plants trees.');
    expect(description.getAttribute('dir')).toBe('auto');
    expect(description.className).toContain('truncate');
    expect(screen.getAllByRole('listitem')[1]?.querySelector('p')).toBeNull();
  });

  it('keeps the stewards and hides Edit while another section is in edit mode', () => {
    renderWithIntl(
      <ProjectStewardsCard
        stewards={[steward('Garden Trust', 'Plants trees.')]}
        pending={[]}
        canEdit
        canStartEditing={false}
      />,
    );

    expect(screen.getByRole('link', { name: 'Garden Trust' })).toBeTruthy();
    expect(screen.getByText('Plants trees.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: en.Edit })).toBeNull();
  });

  it('hides the section from a viewer when the project has no steward', () => {
    const { container } = renderWithIntl(
      <ProjectStewardsCard
        stewards={[]}
        pending={[]}
        canEdit={false}
        canStartEditing
      />,
    );

    expect(container.textContent).toBe('');
  });

  it('shows the empty state to an editor when the project has no steward', () => {
    renderWithIntl(
      <ProjectStewardsCard
        stewards={[]}
        pending={[]}
        canEdit
        canStartEditing
      />,
    );

    expect(screen.getByText('No stewards yet.')).toBeTruthy();
  });

  it('shows pending stewards only to an editor', () => {
    const pending = [steward('Tool Library')];
    renderWithIntl(
      <ProjectStewardsCard
        stewards={[steward('Garden Trust')]}
        pending={pending}
        canEdit={false}
        canStartEditing
      />,
    );

    expect(screen.queryByText('Asked to accept')).toBeNull();

    cleanup();
    renderWithIntl(
      <ProjectStewardsCard
        stewards={[steward('Garden Trust')]}
        pending={pending}
        canEdit
        canStartEditing
      />,
    );

    expect(screen.getByText('Asked to accept')).toBeTruthy();
  });
});
