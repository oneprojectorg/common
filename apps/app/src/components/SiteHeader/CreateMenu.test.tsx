// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { CreateMenu } from './CreateMenu';

const { viewport, push, saveWizardOrigin, capture } = vi.hoisted(() => ({
  viewport: { isMobile: false },
  push: vi.fn(),
  saveWizardOrigin: vi.fn(),
  capture: vi.fn(),
}));

vi.mock('@/hooks/useIsMobile', () => ({
  useIsMobile: () => viewport.isMobile,
}));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push, refresh: vi.fn() }),
  usePathname: () => '/org/acme',
}));

vi.mock('posthog-js/react', () => ({
  usePostHog: () => ({ capture }),
}));

vi.mock('@/components/decisions/CreateProcessWizard/wizardProgress', () => ({
  saveWizardOrigin,
}));

vi.mock('@/components/Profile/ProfileDetails/CreateOrganizationModal', () => ({
  CreateOrganizationModal: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div role="dialog" aria-label="Create organization" /> : null,
}));

const renderMenu = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <CreateMenu />
    </NextIntlClientProvider>,
  );

const openMenu = () =>
  userEvent.click(screen.getByRole('button', { name: 'Create' }));

describe('CreateMenu', () => {
  beforeEach(() => {
    viewport.isMobile = false;
    vi.clearAllMocks();
  });

  afterEach(cleanup);

  it('opens the decision wizard and remembers where from', async () => {
    renderMenu();
    await openMenu();
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Decision process' }),
    );

    expect(saveWizardOrigin).toHaveBeenCalledWith('/org/acme');
    expect(push).toHaveBeenCalledWith('/en/decisions/new');
    expect(capture).toHaveBeenCalledWith('create_menu_item_selected', {
      item: 'decision_process',
    });
  });

  it('opens the create organization dialog', async () => {
    renderMenu();
    await openMenu();
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Organization' }),
    );

    expect(
      screen.getByRole('dialog', { name: 'Create organization' }),
    ).toBeTruthy();
    expect(capture).toHaveBeenCalledWith('create_menu_item_selected', {
      item: 'organization',
    });
  });

  it('opens the project wizard and remembers where from', async () => {
    renderMenu();
    await openMenu();
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Project' }),
    );

    expect(push).toHaveBeenCalledWith('/en/projects/new');
    expect(saveWizardOrigin).toHaveBeenCalledWith('/org/acme');
    expect(capture).toHaveBeenCalledWith('create_menu_item_selected', {
      item: 'project',
    });
  });

  it('lists the items in order', async () => {
    renderMenu();
    await openMenu();
    await screen.findByRole('menuitem', { name: 'Project' });

    expect(
      screen.getAllByRole('menuitem').map((item) => item.textContent?.trim()),
    ).toEqual(['Decision process', 'Organization', 'Project']);
  });

  it('keeps its accessible name when icon-only on mobile', () => {
    viewport.isMobile = true;

    renderMenu();

    expect(
      screen.getByRole('button', { name: 'Create' }).getAttribute('aria-label'),
    ).toBe('Create');
  });
});
