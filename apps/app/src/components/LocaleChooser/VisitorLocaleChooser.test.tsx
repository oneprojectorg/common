// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import messages from '../../lib/i18n/dictionaries/en.json';
import { VisitorLocaleChooser } from './index';

const viewer = vi.hoisted((): { user?: { isAnonymous: boolean } } => ({}));

vi.mock('@/utils/UserProvider', () => ({
  useMaybeUser: () => viewer.user,
}));

vi.mock('@/lib/i18n', async () => {
  const { useTranslations } = await import('next-intl');
  return { useTranslations, usePathname: () => '/' };
});

vi.mock('next/navigation', () => ({
  useParams: () => ({ locale: 'en' }),
}));

const renderChooser = () =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <VisitorLocaleChooser />
    </NextIntlClientProvider>,
  );

const queryChooser = () =>
  screen.queryByRole('button', { name: 'Select language' });

describe('VisitorLocaleChooser', () => {
  afterEach(() => {
    cleanup();
    viewer.user = undefined;
  });

  it('shows for a logged-out visitor', () => {
    renderChooser();
    expect(queryChooser()).not.toBeNull();
  });

  it('shows for an anonymous account, which has no Settings', () => {
    viewer.user = { isAnonymous: true };
    renderChooser();
    expect(queryChooser()).not.toBeNull();
  });

  it('hides for a signed-in user, who changes language in Settings', () => {
    viewer.user = { isAnonymous: false };
    renderChooser();
    expect(queryChooser()).toBeNull();
  });
});
