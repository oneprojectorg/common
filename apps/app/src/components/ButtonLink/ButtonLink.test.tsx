// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { ButtonLink } from './index';

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/',
}));
vi.mock('@/hooks/useForesight', () => ({
  useForesight: () => ({ elementRef: { current: null } }),
}));

const renderLink = (link: ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      {link}
    </NextIntlClientProvider>,
  );

describe('ButtonLink', () => {
  afterEach(cleanup);

  it('opens an external link in a new tab and says so', () => {
    renderLink(
      <ButtonLink external href="https://example.com">
        Docs
      </ButtonLink>,
    );

    const link = screen.getByRole('link', {
      name: (name) => name.endsWith(en.shell.newTabHint),
    });
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noreferrer');
  });

  it('keeps a bare new-tab link silent, as for a download', () => {
    renderLink(
      <ButtonLink href="https://example.com/file.csv" target="_blank">
        Download
      </ButtonLink>,
    );

    expect(screen.getByRole('link', { name: 'Download' })).toBeTruthy();
  });
});
