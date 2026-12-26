// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { CreateMenu } from './CreateMenu';

const { viewport, push, saveWizardOrigin, capture, toast, account } =
  vi.hoisted(() => ({
    viewport: { isMobile: false },
    push: vi.fn(),
    saveWizardOrigin: vi.fn(),
    capture: vi.fn(),
    toast: vi.fn(),
    account: {
      currentProfileId: null,
      organizationUsers: [] as Array<{
        organization: {
          profile: { id: string; name: string; avatarImage: null };
        };
        permissions: { profile: { create: boolean } };
      }>,
    },
  }));

const GARDEN_CLUB_ADMIN = {
  organization: {
    profile: { id: 'garden-club', name: 'Garden Club', avatarImage: null },
  },
  permissions: { profile: { create: true } },
};

vi.mock('@/utils/UserProvider', () => ({ useMaybeUser: () => account }));

vi.mock('@op/sense/Toast', () => ({ toast }));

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
    account.organizationUsers = [GARDEN_CLUB_ADMIN];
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

  it('opens the project wizard and remembers where from, with the tab', async () => {
    window.history.replaceState(null, '', '/org/acme?tab=projects');
    renderMenu();
    await openMenu();
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Project' }),
    );

    expect(push).toHaveBeenCalledWith('/en/projects/new');
    expect(saveWizardOrigin).toHaveBeenCalledWith('/org/acme?tab=projects');
    window.history.replaceState(null, '', '/');
    expect(capture).toHaveBeenCalledWith('create_menu_item_selected', {
      item: 'project',
    });
  });

  it('tells a person who may create in no organization that organizations steward projects, and stays on the page', async () => {
    account.organizationUsers = [];
    renderMenu();
    await openMenu();
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Project' }),
    );

    expect(toast).toHaveBeenCalledWith(
      en.projects.createWizard.noStewardTitle,
      { description: en.projects.createWizard.noStewardDescription },
    );
    expect(push).not.toHaveBeenCalled();
    expect(saveWizardOrigin).not.toHaveBeenCalled();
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
