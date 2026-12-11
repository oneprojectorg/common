'use client';

import { getPublicUrl } from '@/utils';
import { useRequiredUser } from '@/utils/UserProvider';
import { getAvatarImageProps } from '@/utils/getAvatarImageProps';
import { trpc } from '@op/api/client';
import { EntityType, Profile } from '@op/api/encoders';
import { useAuthLogout, useMediaQuery } from '@op/hooks';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from '@op/sense/Dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { Separator } from '@op/sense/Separator';
import { cn } from '@op/sense/lib/utils';
import { screens } from '@op/styles/constants';
import dynamic from 'next/dynamic';
import { ReactNode, useEffect, useRef, useState } from 'react';
import {
  LuArrowLeftToLine,
  LuChevronDown,
  LuCircleHelp,
  LuPencil,
  LuPlus,
  LuSend,
  LuSettings,
} from 'react-icons/lu';

import { useRouter, useTranslations } from '@/lib/i18n';

import { InviteUserModal } from '../InviteUserModal';
import { useCanInviteNewOrganizations } from '../InviteUserModal/useCanInviteNewOrganizations';
import { CreateOrganizationModal } from '../Profile/ProfileDetails/CreateOrganizationModal';
import { UpdateProfileModal } from '../Profile/ProfileDetails/UpdateProfile/UpdateProfileModal';
import { ProfileAvatarLink } from '../ProfileAvatarLink';
import { ProfileSwitchingModal } from '../ProfileSwitchingModal';

// rarely opened, so it stays out of every page's header chunk
const SettingsModal = dynamic(
  () => import('../SettingsModal').then((module) => module.SettingsModal),
  { ssr: false },
);

/**
 * A compact profile/org switcher row. Renders as a base-ui `DropdownMenuItem` in the
 * desktop dropdown (`asMenuItem`) and as a plain button in the mobile bottom
 * sheet — base-ui `Menu.Item` needs a `Menu.Root` context and cannot render
 * inside the sheet's `Dialog`.
 */
const ProfileMenuRow = ({
  profile,
  asMenuItem = false,
  onClose,
  onProfileSwitch,
}: {
  profile: Profile;
  asMenuItem?: boolean;
  onClose?: () => void;
  onProfileSwitch?: (profile: {
    name: string;
    avatarImage?: { name: string } | null;
  }) => void;
}) => {
  const { user } = useRequiredUser();
  const router = useRouter();
  const utils = trpc.useUtils();
  const switchProfile = trpc.account.switchProfile.useMutation({
    onSuccess: () => {
      utils.invalidate();
      // TODO: something is happening when switching so trying this out to see if it helps to continue debugging
      utils.organization.listAllPosts.refetch();
      // Reset all SSR fetches as well
      router.refresh();
    },
  });
  const isCurrent = user.currentProfile?.id === profile.id;

  const handleSelect = () => {
    if (isCurrent) {
      const profilePath =
        profile.type === EntityType.INDIVIDUAL
          ? `/profile/${profile.slug}`
          : `/org/${profile.slug}`;
      router.push(profilePath);
      onClose?.();
      return;
    }

    onProfileSwitch?.({
      name: profile.name,
      avatarImage: profile.avatarImage,
    });
    onClose?.();

    void switchProfile.mutate({
      profileId: profile.id,
    });
  };

  const t = useTranslations();
  const className = MENU_ROW_CLASS;

  const content = (
    <>
      <ProfileAvatar
        name={profile.name}
        {...getAvatarImageProps(getPublicUrl(profile.avatarImage?.name))}
        alt=""
        size="sm"
      />
      <span
        dir="auto"
        className="min-w-0 flex-1 truncate ltr:text-left rtl:text-right"
      >
        {profile.name}
      </span>
      {isCurrent ? (
        <span className="shrink-0 text-sm text-primary">
          {t('shell.activeProfileLabel')}
        </span>
      ) : null}
    </>
  );

  if (asMenuItem) {
    return (
      <DropdownMenuItem className={className} onClick={handleSelect}>
        {content}
      </DropdownMenuItem>
    );
  }

  return (
    <Button
      variant="ghost"
      className={cn(className, 'hover:bg-muted')}
      onClick={handleSelect}
    >
      {content}
    </Button>
  );
};

// `font-normal` undoes Button's `font-strong` in the mobile sheet.
const MENU_ROW_CLASS =
  'flex h-10 w-full cursor-pointer items-center justify-start gap-2 rounded-xs px-2 py-0 text-start text-sm font-normal text-foreground outline-none';

// The legal links sit below Log out as shorter, quieter rows, so they are one
// click away without competing with the menu's actions.
const LEGAL_ROW_CLASS = 'h-8 text-muted-foreground';

// On desktop the rows are real menu items (roving keyboard focus); in the
// mobile sheet base-ui menu items can't mount, so they fall back to buttons /
// plain elements. These live at module scope (not inside AvatarMenuContent) so
// a re-render doesn't remount the whole menu and drop keyboard focus.
const MenuDivider = ({ asMenuItem }: { asMenuItem?: boolean }) =>
  asMenuItem ? <DropdownMenuSeparator /> : <Separator />;

const MenuSection = ({
  asMenuItem,
  className,
  children,
}: {
  asMenuItem?: boolean;
  className?: string;
  children: ReactNode;
}) =>
  asMenuItem ? (
    <DropdownMenuGroup className={className}>{children}</DropdownMenuGroup>
  ) : (
    <div className={className}>{children}</div>
  );

const MenuLabel = ({
  asMenuItem,
  children,
}: {
  asMenuItem?: boolean;
  children: ReactNode;
}) => {
  const className = 'px-2 py-1.5 text-sm font-strong text-muted-foreground';
  return asMenuItem ? (
    <DropdownMenuLabel className={className}>{children}</DropdownMenuLabel>
  ) : (
    <div className={className}>{children}</div>
  );
};

const ActionRow = ({
  asMenuItem,
  className,
  onClick,
  children,
}: {
  asMenuItem?: boolean;
  className?: string;
  onClick: () => void;
  children: ReactNode;
}) => {
  const shared = cn(MENU_ROW_CLASS, className);

  if (asMenuItem) {
    return (
      <DropdownMenuItem className={shared} onClick={onClick}>
        {children}
      </DropdownMenuItem>
    );
  }

  return (
    <Button
      variant="ghost"
      className={cn(shared, 'hover:bg-muted')}
      onClick={onClick}
    >
      {children}
    </Button>
  );
};

// A menu row that navigates (opens an external link). Uses base-ui
// Menu.LinkItem on desktop so it's a real `<a>` in the roving focus; a plain
// anchor in the mobile sheet.
const LinkRow = ({
  asMenuItem,
  href,
  className,
  onClick,
  children,
}: {
  asMenuItem?: boolean;
  href: string;
  className?: string;
  onClick?: () => void;
  children: ReactNode;
}) => {
  const shared = cn(
    MENU_ROW_CLASS,
    'no-underline hover:no-underline',
    className,
  );

  if (asMenuItem) {
    return (
      <DropdownMenuLinkItem
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={shared}
        onClick={onClick}
      >
        {children}
      </DropdownMenuLinkItem>
    );
  }

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={shared}
      onClick={onClick}
    >
      {children}
    </a>
  );
};

const AvatarMenuContent = ({
  asMenuItem = false,
  onClose,
  onProfileSwitch,
  onEditProfile,
  onOpenSettings,
  onCreateOrganization,
  onInviteOthers,
}: {
  asMenuItem?: boolean;
  onClose?: () => void;
  onEditProfile: () => void;
  onOpenSettings: () => void;
  onCreateOrganization: () => void;
  onInviteOthers: () => void;
  onProfileSwitch?: (profile: {
    name: string;
    avatarImage?: { name: string } | null;
  }) => void;
}) => {
  const t = useTranslations();
  const { user } = useRequiredUser();
  const logout = useAuthLogout();
  const canInviteOthers =
    useCanInviteNewOrganizations() &&
    user.currentProfile?.type === EntityType.ORG;

  const { data: profilesData } = trpc.account.getUserProfiles.useQuery();
  const profiles = profilesData?.items;

  const { userProfiles, orgProfiles } =
    profiles?.reduce<{
      userProfiles: Profile[];
      orgProfiles: Profile[];
    }>(
      (acc, profile) => {
        if (!profile) {
          return acc;
        }

        if (profile.type === EntityType.INDIVIDUAL) {
          // TODO: typing here needs to be fixed. Will be easier with new profile types
          acc.userProfiles.push(profile as Profile);
        } else {
          acc.orgProfiles.push(profile as Profile);
        }

        return acc;
      },
      {
        userProfiles: [],
        orgProfiles: [],
      },
    ) ?? {};

  return (
    <>
      {user.profile ? (
        <div className="flex items-center gap-2 p-2">
          <ProfileAvatar
            name={user.profile.name}
            {...getAvatarImageProps(
              getPublicUrl(user.profile.avatarImage?.name),
            )}
            alt=""
          />
          <div className="flex min-w-0 flex-1 flex-col">
            <span
              dir="auto"
              className="truncate font-strong ltr:text-left rtl:text-right"
            >
              {user.profile.name}
            </span>
            {user.profile.bio ? (
              <span
                dir="auto"
                className="truncate text-sm text-muted-foreground ltr:text-left rtl:text-right"
              >
                {user.profile.bio}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      <MenuDivider asMenuItem={asMenuItem} />

      <MenuSection asMenuItem={asMenuItem} className="flex flex-col">
        <ActionRow asMenuItem={asMenuItem} onClick={onEditProfile}>
          <LuPencil className="size-4" /> {t('shell.editProfileAction')}
        </ActionRow>
        {user.isAnonymous ? null : (
          <ActionRow asMenuItem={asMenuItem} onClick={onOpenSettings}>
            <LuSettings className="size-4" /> {t('shell.settingsAction')}
          </ActionRow>
        )}
      </MenuSection>

      <MenuDivider asMenuItem={asMenuItem} />
      <MenuSection asMenuItem={asMenuItem} className="flex flex-col">
        <MenuLabel asMenuItem={asMenuItem}>
          {t('shell.profilesMenuHeading')}
        </MenuLabel>
        {[...(orgProfiles ?? []), ...(userProfiles ?? [])].map((profile) => (
          <ProfileMenuRow
            key={profile.id}
            profile={profile}
            asMenuItem={asMenuItem}
            onClose={onClose}
            onProfileSwitch={onProfileSwitch}
          />
        ))}
        <ActionRow asMenuItem={asMenuItem} onClick={onCreateOrganization}>
          <LuPlus className="size-4" /> {t('shell.createOrganizationAction')}
        </ActionRow>
      </MenuSection>

      <MenuDivider asMenuItem={asMenuItem} />

      <MenuSection asMenuItem={asMenuItem} className="flex flex-col">
        {canInviteOthers ? (
          <ActionRow asMenuItem={asMenuItem} onClick={onInviteOthers}>
            <LuSend className="size-4 rtl:-scale-x-100" />{' '}
            {t('shell.inviteOthersAction')}
          </ActionRow>
        ) : null}
        <LinkRow
          asMenuItem={asMenuItem}
          href="https://oneprojectorg.notion.site/Common-Support-Hub-a9ef0b6622538269927c01e51045638b"
          onClick={onClose}
        >
          <LuCircleHelp className="size-4" /> {t('shell.supportLinkLabel')}
        </LinkRow>
      </MenuSection>

      <MenuDivider asMenuItem={asMenuItem} />

      <MenuSection asMenuItem={asMenuItem} className="flex flex-col">
        <ActionRow
          asMenuItem={asMenuItem}
          onClick={() => {
            // Full-page navigation: client-side routing would re-render the
            // authed tree with a dead session before the redirect lands.
            const goHome = () => window.location.assign('/');
            void logout.mutateAsync().then(goHome, goHome);
            onClose?.();
          }}
        >
          <LuArrowLeftToLine className="size-4 rtl:-scale-x-100" />{' '}
          {t('shell.logOutAction')}
        </ActionRow>
      </MenuSection>

      <MenuDivider asMenuItem={asMenuItem} />

      {/* Not locale-prefixed: the policy pages live at `/info/*`, outside the
          `[locale]` segment, so they stay readable without a session. */}
      <MenuSection asMenuItem={asMenuItem} className="flex flex-col">
        <LinkRow
          asMenuItem={asMenuItem}
          href="/info/privacy"
          className={LEGAL_ROW_CLASS}
          onClick={onClose}
        >
          {t('Privacy Policy')}
          <span className="sr-only"> {t('shell.newTabHint')}</span>
        </LinkRow>
        <LinkRow
          asMenuItem={asMenuItem}
          href="/info/tos"
          className={LEGAL_ROW_CLASS}
          onClick={onClose}
        >
          {t('Terms of Service')}
          <span className="sr-only"> {t('shell.newTabHint')}</span>
        </LinkRow>
      </MenuSection>
    </>
  );
};

export const UserAvatarMenu = ({ className }: { className?: string }) => {
  const t = useTranslations();
  const { user } = useRequiredUser();
  const isMobile = useMediaQuery(`(max-width: ${screens.sm})`);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isCreatingOrganization, setIsCreatingOrganization] = useState(false);
  const [isInvitingOthers, setIsInvitingOthers] = useState(false);
  // mounts on menu open so the chunk is loaded before Settings is picked
  const [shouldMountSettings, setShouldMountSettings] = useState(false);
  const [isSwitchingProfile, setIsSwitchingProfile] = useState(false);
  const [switchingToProfile, setSwitchingToProfile] = useState<{
    name: string;
    avatarImage?: { name: string } | null;
  } | null>(null);
  const previousProfileId = useRef<string | undefined>(user.currentProfile?.id);

  const handleProfileSwitch = (profile: {
    name: string;
    avatarImage?: { name: string } | null;
  }) => {
    setSwitchingToProfile(profile);
    setIsSwitchingProfile(true);
  };

  const closeMenus = () => {
    setIsMenuOpen(false);
    setIsDrawerOpen(false);
  };

  const handleMenuOpenChange = (open: boolean) => {
    setIsMenuOpen(open);
    if (open) {
      setShouldMountSettings(true);
    }
  };

  const handleDrawerOpenChange = (open: boolean) => {
    setIsDrawerOpen(open);
    if (open) {
      setShouldMountSettings(true);
    }
  };

  const openSettings = () => {
    closeMenus();
    setIsSettingsOpen(true);
  };

  const openEditProfile = () => {
    closeMenus();
    setIsEditingProfile(true);
  };

  const openCreateOrganization = () => {
    closeMenus();
    setIsCreatingOrganization(true);
  };

  const openInviteOthers = () => {
    closeMenus();
    setIsInvitingOthers(true);
  };

  // Hide modal when profile actually changes
  useEffect(() => {
    if (
      isSwitchingProfile &&
      user.currentProfile?.id &&
      previousProfileId.current &&
      user.currentProfile.id !== previousProfileId.current
    ) {
      setIsSwitchingProfile(false);
      setSwitchingToProfile(null);
    }
    previousProfileId.current = user.currentProfile?.id;
  }, [user.currentProfile?.id, isSwitchingProfile]);

  const avatarContent = (
    <>
      <ProfileAvatarLink
        name={user.currentProfile?.name}
        src={
          user.currentProfile?.avatarImage?.name
            ? (getPublicUrl(user.currentProfile.avatarImage.name) ?? undefined)
            : undefined
        }
        alt="User avatar"
        size="lg"
      />
      <div className="absolute -end-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-muted ring-2 ring-background">
        <LuChevronDown className="size-3 text-foreground" />
      </div>
    </>
  );

  // Dialogs live outside the menu/sheet so they survive it closing (the
  // shadcn "menu item opens a dialog" pattern).
  const overlays = (
    <>
      <UpdateProfileModal
        isOpen={isEditingProfile}
        setIsOpen={setIsEditingProfile}
      />
      <CreateOrganizationModal
        isOpen={isCreatingOrganization}
        onOpenChange={setIsCreatingOrganization}
      />
      <InviteUserModal
        isOpen={isInvitingOthers}
        onOpenChange={setIsInvitingOthers}
        initialTab="new"
      />
      <ProfileSwitchingModal
        isOpen={isSwitchingProfile}
        avatarImage={switchingToProfile?.avatarImage}
        profileName={switchingToProfile?.name}
        onOpenChange={setIsSwitchingProfile}
      />
      {shouldMountSettings ? (
        <SettingsModal open={isSettingsOpen} onOpenChange={setIsSettingsOpen} />
      ) : null}
    </>
  );

  if (isMobile) {
    return (
      <>
        <Dialog open={isDrawerOpen} onOpenChange={handleDrawerOpenChange}>
          <DialogTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                data-testid="user-menu-trigger"
                className={cn('relative size-10 rounded-full p-0', className)}
              />
            }
          >
            {avatarContent}
          </DialogTrigger>
          {/* A bottom sheet, deliberately opting out of the full-screen default. */}
          <DialogContent
            showCloseButton={false}
            className="top-auto bottom-0 max-h-[85svh] rounded-t p-0"
          >
            <DialogTitle className="sr-only">
              {t('shell.openMenuLabel')}
            </DialogTitle>
            <div className="pb-safe flex min-h-0 w-full flex-1 flex-col gap-0.5 overflow-y-auto p-2 pb-8">
              <AvatarMenuContent
                onClose={() => setIsDrawerOpen(false)}
                onEditProfile={openEditProfile}
                onOpenSettings={openSettings}
                onCreateOrganization={openCreateOrganization}
                onInviteOthers={openInviteOthers}
                onProfileSwitch={handleProfileSwitch}
              />
            </div>
          </DialogContent>
        </Dialog>
        {overlays}
      </>
    );
  }

  return (
    <>
      <DropdownMenu open={isMenuOpen} onOpenChange={handleMenuOpenChange}>
        <DropdownMenuTrigger
          data-testid="user-menu-trigger"
          render={
            <Button
              variant="ghost"
              size="icon"
              className={cn('relative size-10 rounded-full p-0', className)}
            />
          }
        >
          {avatarContent}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="bottom"
          sideOffset={6}
          align="end"
          className="flex w-66 flex-col gap-0.5 rounded-md p-1"
        >
          <AvatarMenuContent
            asMenuItem
            onClose={() => setIsMenuOpen(false)}
            onEditProfile={openEditProfile}
            onOpenSettings={openSettings}
            onCreateOrganization={openCreateOrganization}
            onInviteOthers={openInviteOthers}
            onProfileSwitch={handleProfileSwitch}
          />
        </DropdownMenuContent>
      </DropdownMenu>
      {overlays}
    </>
  );
};
