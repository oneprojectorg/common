'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { trpc } from '@op/api/client';
import { EntityType } from '@op/api/encoders';
import { Header2 } from '@op/sense/Header';
import { Suspense, useId } from 'react';
import { LuArrowUpRight, LuPlay, LuPlus } from 'react-icons/lu';

import { usePathname, useTranslations } from '@/lib/i18n';

import { ButtonLink } from '@/components/ButtonLink';
import ErrorBoundary from '@/components/ErrorBoundary';
import { SUPPORT_URL } from '@/components/SupportLink';

import { saveWizardOrigin } from '../CreateProcessWizard/wizardProgress';
import { FannedProcessSamples } from './illustrations';
import { PROCESS_DEMO_URL } from './links';

/**
 * The home page's invitation to run a first process. It shows to someone who
 * could create one and never has, and who isn't waiting on a decision invite:
 * an invite is the more pressing thing on their home page.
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

/** Whether the home page shows the hero. Suspends while it finds out. */
export function useShowsFirstProcessHero() {
  const canCreate = useFeatureFlag('new_process_admin_enabled');
  // Same input as the home page's pending invites, so both share one cache entry.
  const [[prompt, invites]] = trpc.useSuspenseQueries((q) => [
    q.decision.getFirstProcessPrompt(),
    q.account.listUserInvites({
      entityType: EntityType.DECISION,
      pending: true,
    }),
  ]);

  return canCreate && prompt.isEligible && invites.length === 0;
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
      <Header2 id={headingId} className="mt-2 font-normal">
        {t('heading')}
      </Header2>
      <p className="mt-1 max-w-130 text-muted-foreground">
        {t('homeDescription')}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <ButtonLink
          href={PROCESS_DEMO_URL}
          target="_blank"
          rel="noreferrer"
          variant="outline"
        >
          <LuPlay data-icon="inline-start" className="rtl:-scale-x-100" />
          {t('watchDemoAction')}
          <span className="sr-only"> {tAll('shell.newTabHint')}</span>
        </ButtonLink>
        <ButtonLink
          href="/decisions/new"
          variant="default"
          onClick={() => saveWizardOrigin(pathname)}
        >
          <LuPlus data-icon="inline-start" />
          {tAll('shell.createDecisionAction')}
        </ButtonLink>
      </div>
      <ButtonLink
        href={SUPPORT_URL}
        target="_blank"
        rel="noreferrer"
        variant="ghost"
        className="mt-4 text-muted-foreground"
      >
        {t('supportMaterialsShortAction')}
        <LuArrowUpRight data-icon="inline-end" className="rtl:-scale-x-100" />
        <span className="sr-only"> {tAll('shell.newTabHint')}</span>
      </ButtonLink>
    </section>
  );
}
