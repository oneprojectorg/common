// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { NewProcessButton } from './NewProcessButton';

const { viewport, push, saveWizardOrigin } = vi.hoisted(() => ({
  viewport: { isMobile: false },
  push: vi.fn(),
  saveWizardOrigin: vi.fn(),
}));

vi.mock('@/hooks/useIsMobile', () => ({
  useIsMobile: () => viewport.isMobile,
}));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push, refresh: vi.fn() }),
  usePathname: () => '/org/acme',
}));

vi.mock('@/components/decisions/CreateProcessWizard/wizardProgress', () => ({
  saveWizardOrigin,
}));

const renderButton = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <NewProcessButton />
    </NextIntlClientProvider>,
  );

const button = () => screen.queryByRole('button', { name: 'New process' });

describe('NewProcessButton', () => {
  beforeEach(() => {
    viewport.isMobile = false;
    vi.clearAllMocks();
  });

  afterEach(cleanup);

  it('opens the wizard and remembers where from', async () => {
    renderButton();
    await userEvent.click(screen.getByTestId('create-decision-process-wizard'));

    expect(saveWizardOrigin).toHaveBeenCalledWith('/org/acme');
    expect(push).toHaveBeenCalledWith('/en/decisions/new');
  });

  it('keeps its accessible name when icon-only on mobile', () => {
    viewport.isMobile = true;

    renderButton();

    expect(button()?.getAttribute('aria-label')).toBe('New process');
  });
});
