// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { getProcessProjectsMapPath } from '../ProcessProjects/processProjectsView';
import { ProjectLocationCard } from './ProjectLocationCard';

vi.mock('@/components/decisions/location/dynamicMap', () => ({
  MapCanvas: ({ ariaLabel }: { ariaLabel: string }) => (
    <div role="img" aria-label={ariaLabel} />
  ),
}));

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: (props: React.ComponentProps<'a'>) => <a {...props} />,
}));

const location = {
  placeId: 'place-1',
  address: '1 Main Street',
  lat: 10,
  lng: 20,
};

const renderCard = (
  processMap?: React.ComponentProps<typeof ProjectLocationCard>['processMap'],
) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ProjectLocationCard
        location={location}
        canEdit={false}
        processMap={processMap}
      />
    </NextIntlClientProvider>,
  );

afterEach(cleanup);

describe('ProjectLocationCard', () => {
  it('links to the Projects map of the process with the project in focus', () => {
    renderCard({
      href: getProcessProjectsMapPath({
        processSlug: 'a-process',
        projectSlug: 'a-project',
      }),
      processName: 'A process',
    });

    expect(
      screen
        .getByRole('link', { name: 'See it on the A process map' })
        .getAttribute('href'),
    ).toBe(
      '/decisions/a-process/current?tab=projects&projectsView=map&project=a-project',
    );
  });

  it('has no map link for a project with no process', () => {
    renderCard();

    expect(screen.queryByRole('link')).toBe(null);
    expect(screen.getByText('1 Main Street')).toBeTruthy();
  });
});
