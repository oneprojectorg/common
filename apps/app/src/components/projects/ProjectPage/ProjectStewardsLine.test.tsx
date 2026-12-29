// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type * as React from 'react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import type { ProjectSteward } from './ProjectStewardLink';
import { ProjectStewardsLine } from './ProjectStewardsLine';

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: (props: React.ComponentProps<'a'>) => <a {...props} />,
}));

const steward = (name: string): ProjectSteward => ({
  id: `id-${name}`,
  name,
  slug: name.toLowerCase().replaceAll(' ', '-'),
  bio: null,
  avatarImage: null,
});

const renderWithIntl = (children: ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      {children}
    </NextIntlClientProvider>,
  );

afterEach(cleanup);

describe('ProjectStewardsLine', () => {
  it('renders nothing for a project with no steward', () => {
    const { container } = renderWithIntl(
      <ProjectStewardsLine stewards={[]} hasCover={false} />,
    );

    expect(container.textContent).toBe('');
  });

  it('links one steward to its organization page', () => {
    renderWithIntl(
      <ProjectStewardsLine stewards={[steward('Garden Trust')]} hasCover />,
    );

    expect(screen.getByText(/Stewarded by/).textContent).toBe(
      'Stewarded by Garden Trust',
    );
    expect(
      screen.getByRole('link', { name: 'Garden Trust' }).getAttribute('href'),
    ).toBe('/org/garden-trust');
  });

  it('joins two stewards with "and"', () => {
    renderWithIntl(
      <ProjectStewardsLine
        stewards={[steward('Garden Trust'), steward('Food Bank')]}
        hasCover={false}
      />,
    );

    expect(screen.getByText(/Stewarded by/).textContent).toBe(
      'Stewarded by Garden Trust and Food Bank',
    );
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  it('names every steward but shows at most three faces', () => {
    const { container } = renderWithIntl(
      <ProjectStewardsLine
        stewards={[
          steward('Garden Trust'),
          steward('Food Bank'),
          steward('Tool Library'),
          steward('Youth Club'),
        ]}
        hasCover={false}
      />,
    );

    expect(screen.getByText(/Stewarded by/).textContent).toBe(
      'Stewarded by Garden Trust, Food Bank, Tool Library, and Youth Club',
    );
    expect(screen.getAllByRole('link')).toHaveLength(4);
    expect(
      container.querySelectorAll('[data-slot="face-pile"] li'),
    ).toHaveLength(4);
    expect(screen.getByText('+1')).toBeTruthy();
  });
});
