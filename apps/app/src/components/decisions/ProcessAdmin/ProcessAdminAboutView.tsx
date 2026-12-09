'use client';

import { Header2 } from '@op/sense/Header';
import { cn } from '@op/sense/lib/utils';
import type { JSONContent } from '@tiptap/core';
import dynamic from 'next/dynamic';
import { type ReactNode, type Ref, useId } from 'react';

import { useTranslations } from '@/lib/i18n';

import { OverviewAbout } from '../DecisionOverview';
import { AdminEmptyState } from './AdminEmptyState';

const AboutBodyViewer = dynamic(
  () =>
    import('./ProcessAdminAboutBody').then((module) => module.AboutBodyViewer),
  { loading: () => null },
);

/** The stored body, TipTap JSON or legacy HTML. */
export type AboutBody = string | JSONContent;

export function ReadOnlyAbout({
  body,
  description,
  aboutSlot,
}: {
  body?: AboutBody;
  description: string | null | undefined;
  aboutSlot: ReactNode;
}) {
  const headingId = useId();

  return (
    <AboutFrame headingId={headingId} action={null} boxClassName="">
      <AboutReadView
        body={body}
        description={description}
        aboutSlot={aboutSlot}
      />
    </AboutFrame>
  );
}

export function AboutReadView({
  body,
  description,
  aboutSlot,
}: {
  body?: AboutBody;
  description: string | null | undefined;
  aboutSlot: ReactNode;
}) {
  const t = useTranslations('decisions.processAdmin');

  if (aboutSlot) {
    return <OverviewAbout bodySlot={aboutSlot} />;
  }
  if (body) {
    return <AboutBodyViewer body={body} />;
  }
  if (description) {
    return <OverviewAbout fallbackText={description} />;
  }
  return (
    <AdminEmptyState
      title={t('noAboutTitle')}
      description={t('noAboutDescription')}
    />
  );
}

export function AboutFrame({
  headingId,
  action,
  boxClassName,
  outerRef,
  boxRef,
  isBusy = false,
  children,
}: {
  headingId: string;
  action: ReactNode;
  boxClassName: string;
  outerRef?: Ref<HTMLElement>;
  boxRef?: Ref<HTMLDivElement>;
  isBusy?: boolean;
  children: ReactNode;
}) {
  const t = useTranslations('decisions.processAdmin');

  return (
    // gap-4 matches the phase rail, so the editor's top lines up with the first phase card.
    <section ref={outerRef} className="flex min-w-0 flex-1 flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <Header2 id={headingId} className="text-label">
          {t('aboutHeading')}
        </Header2>
        {action}
      </div>
      <div
        ref={boxRef}
        aria-busy={isBusy || undefined}
        className={cn(
          '-mx-3 -my-2 rounded-lg px-3 py-2 transition-colors',
          boxClassName,
        )}
      >
        {children}
      </div>
    </section>
  );
}
