// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { ProjectUpdatesHeading } from './ProjectUpdatesHeading';

const renderHeading = (updateCount: number) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ProjectUpdatesHeading id="updates-heading" updateCount={updateCount} />
    </NextIntlClientProvider>,
  );

describe('ProjectUpdatesHeading', () => {
  afterEach(cleanup);

  it.each([
    [1, '1 update'],
    [3, '3 updates'],
  ])('counts %i updates as "%s"', (updateCount, text) => {
    renderHeading(updateCount);

    expect(screen.getByRole('heading', { name: 'Updates' })).toBeTruthy();
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('shows no count before the first update', () => {
    renderHeading(0);

    expect(screen.queryByText(/update/)).toBeNull();
  });
});
