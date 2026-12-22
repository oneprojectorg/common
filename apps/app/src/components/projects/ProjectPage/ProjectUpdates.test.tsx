// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { ProjectUpdates } from './ProjectUpdates';
import { defaultPhasesFixture, statusFixture } from './projectFixture';

vi.mock('./updates/ProjectUpdateComposer', () => ({
  ProjectUpdateComposer: () => <form aria-label="Composer" />,
}));

vi.mock('./updates/ProjectUpdatesFeed', () => ({
  ProjectUpdatesFeedSuspense: () => <ul aria-label="Timeline" />,
}));

vi.mock('@/components/PostFeed', () => ({ PostFeedSkeleton: () => null }));

const gardenClub = {
  id: 'organization-profile-1',
  name: 'Garden Club',
  slug: 'garden-club',
  bio: null,
  avatarImage: null,
};

const renderUpdates = (canPost: boolean) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ProjectUpdates
        projectId="project-1"
        profileId="project-profile"
        status={statusFixture('not_started')}
        phase={statusFixture('not_started')}
        onHold={false}
        phases={defaultPhasesFixture}
        updateAuthors={canPost ? [gardenClub] : []}
        canModerate={false}
      />
    </NextIntlClientProvider>,
  );

describe('ProjectUpdates', () => {
  afterEach(cleanup);

  it('shows the composer to a person who can post', () => {
    renderUpdates(true);

    expect(screen.getByRole('form', { name: 'Composer' })).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Timeline' })).toBeTruthy();
  });

  it('shows only the timeline to a participant', () => {
    renderUpdates(false);

    expect(screen.queryByRole('form', { name: 'Composer' })).toBeNull();
    expect(screen.getByRole('list', { name: 'Timeline' })).toBeTruthy();
  });
});
