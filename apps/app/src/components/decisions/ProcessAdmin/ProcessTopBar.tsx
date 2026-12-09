'use client';

import type { ProcessInstanceWithPhases } from '@op/api/encoders';
import { Header2 } from '@op/sense/Header';
import { Suspense } from 'react';
import { LuArrowLeft } from 'react-icons/lu';

import { ButtonLink } from '@/components/ButtonLink';
import { CommonLogo } from '@/components/CommonLogo';
import { LocaleChooser } from '@/components/LocaleChooser';
import { HeaderStart } from '@/components/SiteHeader';
import { SupportLink } from '@/components/SupportLink';

import { DecisionUpdatesToggle } from '../DecisionUpdatesToggle';
import { JoinOrUserMenu } from '../JoinAccountModal';
import { ProcessAdminSettingsDialog } from './ProcessAdminSettingsDialog';
import { getProcessAdminStatus } from './processAdminStatus';

export interface ProcessTopBarProcess {
  name: string;
  instance: ProcessInstanceWithPhases;
}

/** The app's bar on a process's pages, fitted to the viewer. Needs a `SidebarProvider` above it. */
export function ProcessTopBar({
  slug,
  process,
  hasAppMenu,
  backTo,
}: {
  slug: string;
  process?: ProcessTopBarProcess;
  hasAppMenu: boolean;
  /** A link back to the process page, labelled with the process's name. */
  backTo?: { href: string; label: string };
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
        <div className="flex min-w-0 items-center gap-3">
          {hasAppMenu ? <HeaderStart /> : <CommonLogo />}
          {backTo ? (
            <Header2 className="min-w-0 text-label leading-5 font-normal">
              <ButtonLink
                href={backTo.href}
                variant="link"
                className="max-w-full min-w-0"
              >
                <LuArrowLeft className="size-4 shrink-0 rtl:-scale-x-100" />
                <span
                  dir="auto"
                  className="truncate ltr:text-left rtl:text-right"
                >
                  {backTo.label}
                </span>
              </ButtonLink>
            </Header2>
          ) : null}
        </div>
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
