// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { InviteUserModal } from './index';

const { eligibility } = vi.hoisted(() => ({
  eligibility: { canInviteNewOrganizations: true },
}));

vi.mock('./useCanInviteNewOrganizations', () => ({
  useCanInviteNewOrganizations: () => eligibility.canInviteNewOrganizations,
}));

vi.mock('./useAdminOrganizations', () => ({
  useAdminOrganizations: () => [{ value: 'org-1', label: 'Acme' }],
}));

vi.mock('@/utils/UserProvider', () => ({
  useRequiredUser: () => ({ user: { currentOrganization: { id: 'org-1' } } }),
}));

vi.mock('@/utils/connectionErrors', () => ({
  analyzeError: () => ({ isConnectionError: false, message: '' }),
  useConnectionStatus: () => true,
}));

vi.mock('@/utils/inviteAnalytics', () => ({ trackUserInvited: vi.fn() }));

vi.mock('@op/sense/Toast', () => ({
  toast: { error: vi.fn(), warning: vi.fn() },
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    organization: {
      invite: {
        useMutation: (options: {
          onSuccess: (
            result: {
              success: boolean;
              details: { successful: string[]; failed: never[] };
            },
            variables: { emails: string[]; organizationId?: string },
          ) => void;
        }) => ({
          isPending: false,
          mutate: (variables: { emails: string[]; organizationId?: string }) =>
            options.onSuccess(
              {
                success: true,
                details: { successful: variables.emails, failed: [] },
              },
              variables,
            ),
        }),
      },
    },
  },
}));

vi.mock('./InviteToExistingOrganization', () => ({
  InviteToExistingOrganization: ({
    setEmails,
    setSelectedRoleId,
  }: {
    setEmails: (emails: string) => void;
    setSelectedRoleId: (roleId: string) => void;
  }) => (
    <button
      type="button"
      onClick={() => {
        setEmails('member@example.com');
        setSelectedRoleId('role-1');
      }}
    >
      Fill member invite
    </button>
  ),
}));

vi.mock('./InviteNewOrganization', () => ({
  InviteNewOrganization: ({
    setEmails,
  }: {
    setEmails: (emails: string) => void;
  }) => (
    <button type="button" onClick={() => setEmails('founder@example.com')}>
      Fill organization invite
    </button>
  ),
}));

const Harness = ({ initialTab }: { initialTab: 'existing' | 'new' }) => {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setIsOpen(true)}>
        Open invite
      </button>
      <InviteUserModal
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        initialTab={initialTab}
      />
    </>
  );
};

const renderModal = (initialTab: 'existing' | 'new') =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <Harness initialTab={initialTab} />
    </NextIntlClientProvider>,
  );

const isSelected = (name: string) =>
  screen.getByRole('tab', { name }).getAttribute('aria-selected') === 'true';

const existingTab = en.org.inviteToMyOrgTab;
const newTab = en.org.inviteNewOrgTab;

describe('InviteUserModal', () => {
  beforeEach(() => {
    eligibility.canInviteNewOrganizations = true;
  });

  afterEach(cleanup);

  it('opens on the tab its caller asks for', async () => {
    renderModal('new');
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Open invite' }));

    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(isSelected(newTab)).toBe(true);
  });

  it("starts on the caller's tab again after being dismissed", async () => {
    renderModal('new');
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Open invite' }));
    await user.click(await screen.findByRole('tab', { name: existingTab }));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.click(screen.getByRole('button', { name: 'Open invite' }));

    await screen.findByRole('dialog');
    expect(isSelected(newTab)).toBe(true);
  });

  it('keeps the tab just used when inviting more', async () => {
    renderModal('new');
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Open invite' }));
    await user.click(await screen.findByRole('tab', { name: existingTab }));
    await user.click(
      screen.getByRole('button', { name: 'Fill member invite' }),
    );
    await user.click(
      screen.getByRole('button', { name: en.org.inviteSendAction }),
    );

    expect(await screen.findByText('Acme')).toBeTruthy();

    await user.click(
      screen.getByRole('button', { name: en.onboarding.inviteMoreAction }),
    );

    await screen.findByRole('tab', { name: existingTab });
    expect(isSelected(existingTab)).toBe(true);
  });

  it('names Common after inviting a new organization', async () => {
    renderModal('new');
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Open invite' }));
    await user.click(
      await screen.findByRole('button', { name: 'Fill organization invite' }),
    );
    await user.click(
      screen.getByRole('button', { name: en.org.inviteSendAction }),
    );

    expect(await screen.findByText('Common')).toBeTruthy();
    expect(screen.queryByText('Acme')).toBeNull();
  });

  it('shows only the member form when new organizations cannot be invited', async () => {
    eligibility.canInviteNewOrganizations = false;
    renderModal('new');
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Open invite' }));

    expect(
      await screen.findByRole('button', { name: 'Fill member invite' }),
    ).toBeTruthy();
    expect(screen.queryByRole('tablist')).toBeNull();
  });
});
