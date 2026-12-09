'use client';

import { useUser } from '@/utils/UserProvider';
import { userCanInteract } from '@/utils/userCanInteract';
import type { ProcessInstanceWithPhases } from '@op/api/encoders';
import { Header2 } from '@op/sense/Header';
import { Suspense } from 'react';
import { LuArrowLeft, LuPencil } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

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

/**
 * The app's bar on a process's pages, fitted to the viewer. The process page
 * wears the app's own start, the menu and the logo, and needs a
 * `SidebarProvider` above it. A page inside the process gets a way back and
 * the process's name instead, and an admin there edits the current phase
 * rather than the process's settings. Below md the language menu goes for
 * viewers whose account settings offer it, so the name keeps room at 360px.
 */
export function ProcessTopBar({
  slug,
  process,
  hasAppMenu = false,
  backHref,
}: {
  slug: string;
  process?: ProcessTopBarProcess;
  hasAppMenu?: boolean;
  /** A link back to the process page, for a page inside the process. */
  backHref?: string;
}) {
  const { user } = useUser();
  const t = useTranslations();
  const access = process?.instance.access;
  const isAdmin = access?.admin === true;
  const canEditSettings =
    backHref === undefined &&
    process !== undefined &&
    isAdmin &&
    getProcessAdminStatus(process.instance.status) === 'live';
  const currentPhaseSlug =
    backHref !== undefined && isAdmin
      ? process?.instance.phases.find(
          (phase) => phase.phaseId === process.instance.currentStateId,
        )?.slug
      : undefined;
  const canReadUpdates = isAdmin || access?.read === true;

  return (
    <header className="sticky top-0 z-30 border-b bg-background">
      <div className="flex h-14 items-center justify-between gap-3 px-4 md:px-6">
        {backHref !== undefined ? (
          <div className="flex min-w-0 items-center gap-3">
            <ButtonLink
              href={backHref}
              variant="link"
              aria-label={t('Back')}
              className="shrink-0 max-md:size-11 max-md:px-0"
            >
              <LuArrowLeft
                className="size-4 rtl:-scale-x-100"
                aria-hidden="true"
              />
              <span className="max-md:hidden">{t('Back')}</span>
            </ButtonLink>
            <span
              aria-hidden="true"
              className="h-6 w-px shrink-0 bg-border max-md:hidden"
            />
            {process ? (
              <Header2 className="min-w-24 text-label leading-5 font-normal">
                <span
                  dir="auto"
                  className="block truncate ltr:text-left rtl:text-right"
                >
                  {process.name}
                </span>
              </Header2>
            ) : null}
          </div>
        ) : (
          <div className="flex min-w-0 items-center gap-3">
            {hasAppMenu ? <HeaderStart /> : <CommonLogo />}
          </div>
        )}
        <div className="flex shrink-0 items-center gap-2 md:gap-3">
          {currentPhaseSlug ? (
            <ButtonLink
              href={`/decisions/${slug}/phase/${currentPhaseSlug}`}
              variant="outline"
              aria-label={t('decisions.processAdmin.editPhaseAction')}
              className="max-md:size-11 max-md:px-0"
            >
              <LuPencil className="size-3.5" aria-hidden="true" />
              <span className="max-md:hidden">
                {t('decisions.processAdmin.editPhaseAction')}
              </span>
            </ButtonLink>
          ) : null}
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
          <LocaleChooser
            className={userCanInteract(user) ? 'max-md:hidden' : undefined}
          />
          <JoinOrUserMenu canJoin={access?.submitProposals === true} />
        </div>
      </div>
    </header>
  );
}
