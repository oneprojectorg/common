'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { ClientOnly } from '@/utils/ClientOnly';
import { useUser } from '@/utils/UserProvider';
import { getLoginHref } from '@/utils/getLoginHref';
import { Button } from '@op/sense/Button';
import { SidebarTrigger } from '@op/sense/Sidebar';
import { Skeleton } from '@op/sense/Skeleton';
import { cn } from '@op/sense/lib/utils';
import { Suspense, useState } from 'react';
import { LuAlignJustify, LuSearch } from 'react-icons/lu';

import { Link, useTranslations } from '@/lib/i18n';

import { CommonLogo } from '../CommonLogo';
import ErrorBoundary from '../ErrorBoundary';
import { VisitorLocaleChooser } from '../LocaleChooser';
import { SearchInput } from '../SearchInput';
import { PROJECTS_FEATURE_FLAG } from '../projects/featureFlag';
import { CreateMenu } from './CreateMenu';
import { NewProcessButton } from './NewProcessButton';
import { NotificationsMenu } from './NotificationsMenu';
import { UserAvatarMenu } from './UserAvatarMenu';

export { UserAvatarMenu };

/**
 * Account control for headers on public surfaces: signed-in, non-anonymous
 * users get the avatar menu; logged-out visitors and anonymous accounts get a
 * "Log in" button instead (they have no account menu to show).
 */
export const HeaderUserMenu = ({ className }: { className?: string }) => {
  const t = useTranslations();
  const { user } = useUser();

  if (user && !user.isAnonymous) {
    return <UserAvatarMenu className={className} />;
  }

  return (
    // Native nav: /login is outside the [locale] tree, so a RAC link 404s at /en/login.
    <Button
      size="sm"
      className={className}
      onClick={() =>
        window.location.assign(
          getLoginHref({
            attempted: window.location.pathname + window.location.search,
          }),
        )
      }
    >
      {t('shell.logInAction')}
    </Button>
  );
};

/**
 * Right-side header actions. Creating and the account menu are authed
 * features; signed-out and anonymous visitors get the locale chooser.
 */
const HeaderActions = () => {
  const { user } = useUser();
  const isProjectsEnabled = useFeatureFlag(PROJECTS_FEATURE_FLAG);

  return (
    <ClientOnly>
      {user && (isProjectsEnabled ? <CreateMenu /> : <NewProcessButton />)}
      {user && !user.isAnonymous && <NotificationsMenu />}
      <VisitorLocaleChooser />
      {user && <HeaderAccountMenu />}
    </ClientOnly>
  );
};

/** The app menu trigger and the logo home. Needs a `SidebarProvider` above it. */
export const HeaderStart = ({ className }: { className?: string }) => {
  const t = useTranslations();

  return (
    <div className={cn('flex items-center gap-3', className)}>
      <SidebarTrigger
        aria-label={t('shell.toggleSidebarLabel')}
        className="size-8 rounded-lg md:size-11"
      >
        <LuAlignJustify className="size-4" />
      </SidebarTrigger>
      <Link href="/" aria-label={t('Home')}>
        <CommonLogo />
      </Link>
    </div>
  );
};

/** The signed-in account menu with its loading and error placeholders. */
export const HeaderAccountMenu = () => (
  <ErrorBoundary
    fallback={
      <div className="size-10 rounded-full border bg-background shadow" />
    }
  >
    <Suspense
      fallback={
        <Skeleton className="size-10 rounded-full border bg-background shadow" />
      }
    >
      <UserAvatarMenu />
    </Suspense>
  </ErrorBoundary>
);

/**
 * One responsive header for desktop and mobile. Rendered once (not a
 * desktop/mobile pair), so shared bits — logo, menu trigger, actions — mount a
 * single time; that's what keeps CommonLogo's inlined gradient ids unique.
 *
 * Layout: `gridCentered` 3-column grid on md+ (logo | centered search |
 * actions); a flex row below md (logo ... [search icon + actions]). Below md
 * the search icon expands to a full-width input + Cancel over the whole bar.
 */
export const SiteHeader = () => {
  const t = useTranslations();
  const [isMobileSearchExpanded, setIsMobileSearchExpanded] = useState(false);

  return (
    <header className="relative z-20 flex h-auto w-full items-center justify-between gap-3 border-b border-border bg-background px-4 py-2 md:grid md:grid-cols-[1fr_auto_1fr] md:px-6">
      <HeaderStart className={cn(isMobileSearchExpanded && 'hidden')} />

      <ErrorBoundary fallback={<Skeleton className="h-11 w-96" />}>
        <div
          className={cn(
            // min-w-0 lets this grid cell shrink below the field's content
            // width so the centered search narrows instead of overflowing.
            'flex min-w-0 items-center',
            isMobileSearchExpanded ? 'w-full' : 'hidden md:flex',
          )}
        >
          <SearchInput />
          <Button
            variant="ghost"
            onClick={() => setIsMobileSearchExpanded(false)}
            className={cn(
              'ms-3 text-muted-foreground',
              !isMobileSearchExpanded && 'hidden',
            )}
          >
            {t('Cancel')}
          </Button>
        </div>
      </ErrorBoundary>

      <div
        className={cn(
          'flex items-center gap-2 md:justify-self-end',
          isMobileSearchExpanded && 'hidden',
        )}
      >
        <Button
          variant="outline"
          size="icon"
          onClick={() => setIsMobileSearchExpanded(true)}
          aria-label={t('Search')}
          className="md:hidden"
        >
          <LuSearch className="size-4 text-muted-foreground" />
        </Button>
        <HeaderActions />
      </div>
    </header>
  );
};
