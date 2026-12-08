'use client';

import { useUser } from '@/utils/UserProvider';
import { userCanInteract } from '@/utils/userCanInteract';
import type { ProcessInstanceWithPhases } from '@op/api/encoders';
import { SidebarProvider } from '@op/sense/Sidebar';
import { StatusBadge } from '@op/sense/StatusBadge';
import { type ReactNode, Suspense } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ButtonLink } from '@/components/ButtonLink';
import { CommonLogo } from '@/components/CommonLogo';
import { LocaleChooser } from '@/components/LocaleChooser';
import { SidebarNav } from '@/components/SidebarNav';
import { SIDEBAR_NAV_STYLE } from '@/components/SidebarNav/sidebarNavStyle';
import { HeaderStart } from '@/components/SiteHeader';
import { SupportLink } from '@/components/SupportLink';

import { DecisionUpdatesToggle } from '../DecisionUpdatesToggle';
import { JoinOrUserMenu } from '../JoinAccountModal';
import { ProcessAdminLaunchButton } from './ProcessAdminLaunchButton';
import { ProcessAdminSettingsDialog } from './ProcessAdminSettingsDialog';
import { ProcessAdminsDialog } from './ProcessAdminsDialog';
import { getProcessAdminStatus } from './processAdminStatus';

interface AdminProcess {
  name: string;
  instance: ProcessInstanceWithPhases;
}

interface ProcessAdminFrameProps {
  slug: string;
  /** Omitted when the process failed to load: the bar then offers only the app's own controls. */
  process?: AdminProcess;
  children: ReactNode;
}

/**
 * The process page's chrome. An admin's draft gets the setup bar; every other
 * state, and a failed load, gets the app's own bar, with the app menu beside
 * the page for viewers inside the network.
 */
export function ProcessAdminFrame({
  slug,
  process,
  children,
}: ProcessAdminFrameProps) {
  const { user } = useUser();
  const isDraft =
    process !== undefined &&
    process.instance.access?.admin === true &&
    getProcessAdminStatus(process.instance.status) === 'draft';
  // The app menu lists the viewer's network, which a logged-out or anonymous
  // viewer is not part of.
  const hasAppMenu = !isDraft && userCanInteract(user);

  return (
    <SidebarProvider
      defaultOpen={false}
      style={SIDEBAR_NAV_STYLE}
      className="min-h-dvh flex-col bg-background [--header-height:--spacing(14)]"
    >
      {isDraft ? (
        <DraftTopBar slug={slug} instance={process.instance} />
      ) : (
        <AppTopBar slug={slug} process={process} hasAppMenu={hasAppMenu} />
      )}
      <div className="flex flex-1">
        {hasAppMenu ? <SidebarNav /> : null}
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </div>
    </SidebarProvider>
  );
}

function AppTopBar({
  slug,
  process,
  hasAppMenu,
}: {
  slug: string;
  process?: AdminProcess;
  hasAppMenu: boolean;
}) {
  const access = process?.instance.access;
  const canEditSettings =
    process !== undefined &&
    access?.admin === true &&
    getProcessAdminStatus(process.instance.status) === 'live';
  const canReadUpdates = access?.admin === true || access?.read === true;

  return (
    <header className="sticky top-0 z-30 border-b bg-background">
      <div className="flex h-14 items-center justify-between gap-3 px-4 md:px-6">
        {hasAppMenu ? <HeaderStart /> : <CommonLogo />}
        <div className="flex items-center gap-2 md:gap-3">
          {canEditSettings ? (
            <ProcessAdminSettingsDialog
              slug={slug}
              name={process.name}
              instance={process.instance}
            />
          ) : null}
          {canReadUpdates ? (
            <Suspense fallback={null}>
              <DecisionUpdatesToggle />
            </Suspense>
          ) : null}
          <SupportLink />
          <LocaleChooser />
          <JoinOrUserMenu canJoin={access?.submitProposals === true} />
        </div>
      </div>
    </header>
  );
}

function DraftTopBar({
  slug,
  instance,
}: {
  slug: string;
  instance: ProcessInstanceWithPhases;
}) {
  const t = useTranslations('decisions.processAdmin');

  return (
    <header className="sticky top-0 z-30 border-b bg-accent">
      <div className="grid h-14 grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 md:px-6">
        <div className="flex min-w-0 items-center">
          <ButtonLink href="/decisions" variant="link">
            {t('saveAndExitAction')}
          </ButtonLink>
        </div>
        <StatusBadge variant="inactive" icon={false}>
          {t('draftProcessBadge')}
        </StatusBadge>
        <div className="flex items-center justify-end gap-2">
          {instance.profileId ? (
            <ProcessAdminsDialog profileId={instance.profileId} />
          ) : null}
          <ProcessAdminLaunchButton slug={slug} instance={instance} />
        </div>
      </div>
    </header>
  );
}
