'use client';

import { useUser } from '@/utils/UserProvider';
import { userCanInteract } from '@/utils/userCanInteract';
import type { ProcessInstanceWithPhases } from '@op/api/encoders';
import { Header2 } from '@op/sense/Header';
import { Separator } from '@op/sense/Separator';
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

type ProcessTopBarProps = {
  slug: string;
  process?: ProcessTopBarProcess;
} & (
  | {
      /** The process page itself. The app menu needs a `SidebarProvider` above it. */
      variant: 'process';
      hasAppMenu: boolean;
    }
  | {
      /** A page inside the process, with a way back to the process page. */
      variant: 'inside';
    }
);

/**
 * Below md the language menu hides for viewers whose account settings offer
 * it, so the process name keeps room at 360px.
 */
export function ProcessTopBar(props: ProcessTopBarProps) {
  const { slug, process, variant } = props;
  const { user } = useUser();
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const access = process?.instance.access;
  const isAdmin = access?.admin === true;
  const canEditSettings =
    variant === 'process' &&
    process !== undefined &&
    isAdmin &&
    getProcessAdminStatus(process.instance.status) === 'live';
  const currentPhaseSlug =
    variant === 'inside' && isAdmin
      ? process?.instance.phases.find(
          (phase) => phase.phaseId === process.instance.currentStateId,
        )?.slug
      : undefined;
  const canReadUpdates = isAdmin || access?.read === true;

  return (
    <header
      data-launch="header"
      className="sticky top-0 z-30 border-b bg-background"
    >
      <div className="flex h-14 items-center justify-between gap-3 px-4 md:px-6">
        <div className="flex min-w-0 items-center gap-3">
          {props.variant === 'inside' ? (
            <>
              <ButtonLink
                href={`/decisions/${slug}`}
                variant="link"
                aria-label={tShared('Back')}
                className="shrink-0 max-md:size-11 max-md:px-0"
              >
                <LuArrowLeft
                  className="size-4 rtl:-scale-x-100"
                  aria-hidden="true"
                />
                <span className="max-md:hidden">{tShared('Back')}</span>
              </ButtonLink>
              <Separator
                aria-hidden="true"
                orientation="vertical"
                className="max-md:hidden data-vertical:h-6 data-vertical:self-center"
              />
              {process ? (
                <Header2 className="min-w-0 text-label leading-5 font-normal">
                  <span
                    dir="auto"
                    className="block truncate ltr:text-left rtl:text-right"
                  >
                    {process.name}
                  </span>
                </Header2>
              ) : null}
            </>
          ) : props.hasAppMenu ? (
            <HeaderStart />
          ) : (
            <CommonLogo />
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2 md:gap-3">
          {currentPhaseSlug ? (
            <ButtonLink
              href={`/decisions/${slug}/phase/${currentPhaseSlug}`}
              variant="outline"
              aria-label={t('editPhaseAction')}
              className="max-md:size-11 max-md:px-0"
            >
              <LuPencil className="size-3.5" aria-hidden="true" />
              <span className="max-md:hidden">{t('editPhaseAction')}</span>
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
