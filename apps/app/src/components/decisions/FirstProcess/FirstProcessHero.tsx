'use client';

import { trpc } from '@op/api/client';
import { EntityType, ProcessStatus } from '@op/api/encoders';
import { Header2 } from '@op/sense/Header';
import { Suspense, useId } from 'react';
import { LuArrowUpRight, LuPlay, LuPlus } from 'react-icons/lu';

import { usePathname, useTranslations } from '@/lib/i18n';

import { ButtonLink } from '@/components/ButtonLink';
import { ExternalLinkButton } from '@/components/ButtonLink/ExternalLinkButton';
import ErrorBoundary from '@/components/ErrorBoundary';
import { SUPPORT_URL } from '@/components/SupportLink';

import { WIZARD_PATH } from '../CreateProcessWizard/entry';
import { saveWizardOrigin } from '../CreateProcessWizard/wizardProgress';
import { FannedProcessSamples } from './illustrations';
import { PROCESS_DEMO_URL } from './links';

/**
 * The home page's invitation to run a process. It shows to someone with
 * nothing going on: no drafts, no live processes and no decision invite, which
 * would be the more pressing thing on their home page.
 */
export function FirstProcessHero() {
  return (
    <ErrorBoundary fallback={<></>}>
      <Suspense fallback={null}>
        <FirstProcessHeroSuspense />
      </Suspense>
    </ErrorBoundary>
  );
}

export function useShowsFirstProcessHero() {
  const [[drafts, active, invites, prompt]] = trpc.useSuspenseQueries((q) => [
    q.decision.listDecisionProfiles({
      limit: 1,
      status: [ProcessStatus.DRAFT],
    }),
    q.decision.listDecisionProfiles({
      limit: 1,
      status: [ProcessStatus.PUBLISHED],
    }),
    // Same input as the home page's pending invites, so both share one cache entry.
    q.account.listUserInvites({
      entityType: EntityType.DECISION,
      pending: true,
    }),
    q.decision.getFirstProcessPrompt(),
  ]);

  return (
    drafts.items.length === 0 &&
    active.items.length === 0 &&
    invites.length === 0 &&
    prompt.isEligible
  );
}

function FirstProcessHeroSuspense() {
  const t = useTranslations('decisions.firstProcess');
  const tAll = useTranslations();
  const pathname = usePathname();
  const headingId = useId();
  const showsHero = useShowsFirstProcessHero();

  if (!showsHero) {
    return null;
  }

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col items-center rounded-2xl border bg-fade-teal px-4 pt-6 pb-14 text-center sm:px-8"
    >
      <FannedProcessSamples />
      <Header2 id={headingId} className="mt-2">
        {t('heading')}
      </Header2>
      <p className="mt-1 max-w-130 text-muted-foreground">
        {t('homeDescription')}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <ExternalLinkButton href={PROCESS_DEMO_URL} variant="outline">
          <LuPlay data-icon="inline-start" className="rtl:-scale-x-100" />
          {t('watchDemoAction')}
        </ExternalLinkButton>
        <ButtonLink
          href={WIZARD_PATH}
          variant="default"
          onClick={() => saveWizardOrigin(pathname)}
        >
          <LuPlus data-icon="inline-start" />
          {tAll('shell.createDecisionAction')}
        </ButtonLink>
      </div>
      <ExternalLinkButton
        href={SUPPORT_URL}
        variant="ghost"
        className="mt-4 text-muted-foreground"
      >
        {t('supportMaterialsShortAction')}
        <LuArrowUpRight data-icon="inline-end" className="rtl:-scale-x-100" />
      </ExternalLinkButton>
    </section>
  );
}
