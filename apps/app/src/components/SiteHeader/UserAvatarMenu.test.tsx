// @vitest-environment jsdom
import { EntityType } from '@op/api/encoders';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { UserAvatarMenu } from './UserAvatarMenu';

const { session } = vi.hoisted(() => ({
  session: {
    canInviteNewOrganizations: true,
    profileType: 'org' as string,
    areProfilesLoaded: true,
  },
}));

vi.mock('@/utils/UserProvider', () => ({
  useRequiredUser: () => ({
    user: {
      profile: { name: 'Ada', avatarImage: null, bio: null },
      currentProfile: {
        id: 'profile-1',
        name: 'Acme',
        type: session.profileType,
        avatarImage: null,
      },
    },
  }),
}));

vi.mock('../InviteUserModal/useCanInviteNewOrganizations', () => ({
  useCanInviteNewOrganizations: () => session.canInviteNewOrganizations,
}));

vi.mock('../InviteUserModal', () => ({
  InviteUserModal: ({
    isOpen,
    initialTab,
  }: {
    isOpen: boolean;
    initialTab: string;
  }) => (isOpen ? <p>Invite modal on {initialTab}</p> : null),
}));

vi.mock('../Profile/ProfileDetails/CreateOrganizationModal', () => ({
  CreateOrganizationModal: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <p>Create organization modal</p> : null,
}));

vi.mock('../Profile/ProfileDetails/UpdateProfile/UpdateProfileModal', () => ({
  UpdateProfileModal: () => null,
}));

vi.mock('../ProfileSwitchingModal', () => ({
  ProfileSwitchingModal: () => null,
}));

vi.mock('@/hooks/useFeatureFlag', () => ({ useFeatureFlag: () => false }));

vi.mock('@op/hooks', () => ({
  useAuthLogout: () => ({ mutate: vi.fn() }),
  useMediaQuery: () => false,
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({}),
    account: {
      getUserProfiles: {
        useQuery: () => ({
          data: session.areProfilesLoaded
            ? {
                items: [
                  {
                    id: 'profile-1',
                    name: 'Acme',
                    slug: 'acme',
                    type: 'org',
                    avatarImage: null,
                  },
                ],
              }
            : undefined,
        }),
      },
      switchProfile: { useMutation: () => ({ mutate: vi.fn() }) },
    },
  },
}));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/',
}));

const openMenu = async () => {
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <UserAvatarMenu />
    </NextIntlClientProvider>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByTestId('user-menu-trigger'));
  await screen.findByRole('menu');
  return user;
};

const inviteRow = () =>
  screen.queryByRole('menuitem', { name: en.shell.inviteOthersAction });

describe('UserAvatarMenu', () => {
  beforeEach(() => {
    session.canInviteNewOrganizations = true;
    session.profileType = EntityType.ORG;
    session.areProfilesLoaded = true;
  });

  afterEach(cleanup);

  it('opens the invite modal on the new-organization tab', async () => {
    const user = await openMenu();

    const row = inviteRow();
    expect(row).not.toBeNull();
    if (row) {
      await user.click(row);
    }

    expect(await screen.findByText('Invite modal on new')).toBeTruthy();
  });

  it('hides the invite row when acting as an individual', async () => {
    session.profileType = EntityType.INDIVIDUAL;
    await openMenu();

    expect(inviteRow()).toBeNull();
    expect(
      screen.getByRole('menuitem', { name: en.shell.editProfileAction }),
    ).toBeTruthy();
  });

  it('hides the invite row when new organizations cannot be invited', async () => {
    session.canInviteNewOrganizations = false;
    await openMenu();

    expect(inviteRow()).toBeNull();
    expect(
      screen.getByRole('menuitem', { name: en.shell.editProfileAction }),
    ).toBeTruthy();
  });

  it('opens the create-organization modal', async () => {
    const user = await openMenu();

    await user.click(
      screen.getByRole('menuitem', { name: en.shell.createOrganizationAction }),
    );

    expect(await screen.findByText('Create organization modal')).toBeTruthy();
  });

  it('offers Create organization before the profile list has loaded', async () => {
    session.areProfilesLoaded = false;
    await openMenu();

    expect(
      screen.getByRole('menuitem', { name: en.shell.createOrganizationAction }),
    ).toBeTruthy();
  });
});
