'use client';

import { useUser } from '@/utils/UserProvider';
import { userCanInteract } from '@/utils/userCanInteract';
import type { ProcessInstanceWithPhases } from '@op/api/encoders';
import { SidebarProvider } from '@op/sense/Sidebar';
import { StatusBadge } from '@op/sense/StatusBadge';
import { cn } from '@op/sense/lib/utils';
import type { ReactNode, Ref } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ButtonLink } from '@/components/ButtonLink';
import { SidebarNav } from '@/components/SidebarNav';
import { SIDEBAR_NAV_STYLE } from '@/components/SidebarNav/sidebarNavStyle';

import { ProcessAdminLaunchButton } from './ProcessAdminLaunchButton';
import { ProcessAdminsDialog } from './ProcessAdminsDialog';
import { type ProcessTopBarProcess, ProcessTopBar } from './ProcessTopBar';
import { getProcessAdminStatus } from './processAdminStatus';

interface ProcessAdminFrameProps {
  slug: string;
  /** Omitted when the process failed to load: the bar then offers only the app's own controls. */
  process?: ProcessTopBarProcess;
  /** The draft the admin just launched, while the page changes to the live process. */
  launchedFrom?: { slug: string; instance: ProcessInstanceWithPhases };
  /** Holds the page still while it waits to change, e.g. for the launched process to load. */
  isBusy?: boolean;
  scrollRef?: Ref<HTMLDivElement>;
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
  launchedFrom,
  isBusy = false,
  scrollRef,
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
      inert={isBusy}
      aria-busy={isBusy || undefined}
      className={cn(
        'h-dvh flex-col bg-background [--header-height:--spacing(14)]',
        launchedFrom && 'launch-playing',
      )}
    >
      <FrameTopBar
        slug={slug}
        process={process}
        launchedFrom={launchedFrom}
        isDraft={isDraft}
        hasAppMenu={hasAppMenu}
      />
      <div className="flex min-h-0 flex-1">
        {hasAppMenu ? <SidebarNav /> : null}
        <div
          ref={scrollRef}
          className="flex min-w-0 flex-1 flex-col overflow-x-clip overflow-y-auto [scrollbar-gutter:stable]"
        >
          {children}
        </div>
      </div>
    </SidebarProvider>
  );
}

function FrameTopBar({
  slug,
  process,
  launchedFrom,
  isDraft,
  hasAppMenu,
}: Pick<ProcessAdminFrameProps, 'slug' | 'process' | 'launchedFrom'> & {
  isDraft: boolean;
  hasAppMenu: boolean;
}) {
  if (isDraft && process) {
    return <DraftTopBar slug={slug} instance={process.instance} />;
  }
  const liveTopBar = (
    <ProcessTopBar
      slug={slug}
      process={process}
      variant="process"
      hasAppMenu={hasAppMenu}
    />
  );
  if (!launchedFrom) {
    return liveTopBar;
  }
  return (
    <div className="sticky top-0 z-30 bg-background">
      <div data-launch="header-draft" inert>
        <DraftTopBar
          slug={launchedFrom.slug}
          instance={launchedFrom.instance}
        />
      </div>
      <div data-launch="header-live" className="absolute inset-0">
        {liveTopBar}
      </div>
    </div>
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
    <header className="border-b bg-accent">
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
