// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { ProcessAdminsDialog } from './ProcessAdminsDialog';

const { data } = vi.hoisted(() => ({
  data: { adminCount: 2, inviteRoleIds: [] as string[], isLoading: false },
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    profile: {
      listRoles: {
        useSuspenseQuery: () => [
          {
            items: [
              { id: 'role-admin', name: 'Admin', permissions: { admin: true } },
            ],
          },
        ],
      },
    },
    useSuspenseQueries: () => {
      if (data.isLoading) {
        throw new Promise(() => {});
      }
      return [
        [
          {
            items: Array.from({ length: data.adminCount }, (_, index) => ({
              id: `admin-${index}`,
            })),
          },
          {
            items: data.inviteRoleIds.map((accessRoleId, index) => ({
              id: `invite-${index}`,
              accessRoleId,
            })),
          },
        ],
      ];
    },
  },
}));

vi.mock('./ProcessAdminsPanel', () => ({
  ProcessAdminsPanel: ({ profileId }: { profileId: string }) => (
    <p>Admins of {profileId}</p>
  ),
}));

beforeEach(() => {
  data.adminCount = 2;
  data.inviteRoleIds = [];
  data.isLoading = false;
});

afterEach(cleanup);

const renderDialog = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ProcessAdminsDialog profileId="profile-9" />
    </NextIntlClientProvider>,
  );

describe('ProcessAdminsDialog', () => {
  it('opens the admins panel for the process it was given', async () => {
    renderDialog();
    const user = userEvent.setup();

    expect(screen.queryByText('Admins of profile-9')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Manage admins' }));

    expect(
      await screen.findByRole('dialog', { name: 'Manage admins' }),
    ).toBeTruthy();
    expect(screen.getByText('Admins of profile-9')).toBeTruthy();
  });

  it('offers to add an admin while the process has only one', async () => {
    data.adminCount = 1;
    renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Add admin' }));

    expect(
      await screen.findByRole('dialog', { name: 'Add admin' }),
    ).toBeTruthy();
  });

  it('manages admins once a second admin is invited, before they accept', () => {
    data.adminCount = 1;
    data.inviteRoleIds = ['role-admin'];
    renderDialog();

    expect(screen.getByRole('button', { name: 'Manage admins' })).toBeTruthy();
  });

  it('still offers to add an admin when the only invite is for another role', () => {
    data.adminCount = 1;
    data.inviteRoleIds = ['role-member'];
    renderDialog();

    expect(screen.getByRole('button', { name: 'Add admin' })).toBeTruthy();
  });

  it('shows a skeleton, not a label, while the admins load', () => {
    data.isLoading = true;
    renderDialog();

    expect(screen.queryByRole('button')).toBeNull();
    expect(document.querySelector('[data-slot="skeleton"]')).not.toBeNull();
  });

  it('closes on Done', async () => {
    renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Manage admins' }));
    await user.click(await screen.findByRole('button', { name: 'Done' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
