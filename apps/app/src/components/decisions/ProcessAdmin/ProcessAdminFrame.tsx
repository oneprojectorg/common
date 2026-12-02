'use client';

import type { ProcessInstanceWithPhases } from '@op/api/encoders';
import { SidebarProvider } from '@op/sense/Sidebar';
import { StatusBadge } from '@op/sense/StatusBadge';
import { type ReactNode, type Ref, useEffect, useRef } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ButtonLink } from '@/components/ButtonLink';
import { LocaleChooser } from '@/components/LocaleChooser';
import { SidebarNav } from '@/components/SidebarNav';
import { SIDEBAR_NAV_STYLE } from '@/components/SidebarNav/sidebarNavStyle';
import { HeaderAccountMenu, HeaderStart } from '@/components/SiteHeader';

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
 * The admin page's chrome. A draft gets the setup bar; every other state, and
 * a failed load, gets the app's own bar with its menu beside the page.
 */
export function ProcessAdminFrame({
  slug,
  process,
  children,
}: ProcessAdminFrameProps) {
  const isDraft =
    process !== undefined &&
    getProcessAdminStatus(process.instance.status) === 'draft';
  const settingsTriggerRef = useRef<HTMLButtonElement>(null);
  const isLaunchedHere = useRef(false);

  useEffect(() => {
    if (!isDraft && isLaunchedHere.current) {
      isLaunchedHere.current = false;
      settingsTriggerRef.current?.focus();
    }
  }, [isDraft]);

  return (
    <SidebarProvider
      defaultOpen={false}
      style={SIDEBAR_NAV_STYLE}
      className="min-h-dvh flex-col bg-background [--header-height:--spacing(14)]"
    >
      {isDraft ? (
        <DraftTopBar
          slug={slug}
          instance={process.instance}
          onLaunched={() => {
            isLaunchedHere.current = true;
          }}
        />
      ) : (
        <AppTopBar
          slug={slug}
          process={process}
          settingsTriggerRef={settingsTriggerRef}
        />
      )}
      <div className="flex flex-1">
        {isDraft ? null : <SidebarNav />}
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </div>
    </SidebarProvider>
  );
}

function AppTopBar({
  slug,
  process,
  settingsTriggerRef,
}: {
  slug: string;
  process?: AdminProcess;
  settingsTriggerRef: Ref<HTMLButtonElement>;
}) {
  const isLive =
    process !== undefined &&
    getProcessAdminStatus(process.instance.status) === 'live';

  return (
    <header className="sticky top-0 z-30 border-b bg-background">
      <div className="flex h-14 items-center justify-between gap-3 px-4 md:px-6">
        <HeaderStart />
        <div className="flex items-center gap-2 md:gap-3">
          {isLive ? (
            <ProcessAdminSettingsDialog
              slug={slug}
              name={process.name}
              instance={process.instance}
              triggerRef={settingsTriggerRef}
            />
          ) : null}
          <LocaleChooser />
          <HeaderAccountMenu />
        </div>
      </div>
    </header>
  );
}

function DraftTopBar({
  slug,
  instance,
  onLaunched,
}: {
  slug: string;
  instance: ProcessInstanceWithPhases;
  onLaunched: () => void;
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
          <ProcessAdminLaunchButton
            slug={slug}
            instance={instance}
            onLaunched={onLaunched}
          />
        </div>
      </div>
    </header>
  );
}
