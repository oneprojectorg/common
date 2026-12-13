'use client';

import type { ProcessType } from '@op/common/client';
import { Header2 } from '@op/sense/Header';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from '@op/sense/Item';
import { cn } from '@op/sense/lib/utils';
import { useId } from 'react';
import { LuChevronRight } from 'react-icons/lu';

import { Link, usePathname, useTranslations } from '@/lib/i18n';

import { ExternalLinkButton } from '@/components/ButtonLink/ExternalLinkButton';
import { SUPPORT_URL } from '@/components/SupportLink';

import { wizardPathForType } from '../CreateProcessWizard/entry';
import { TYPE_OPTIONS } from '../CreateProcessWizard/questions';
import { saveWizardOrigin } from '../CreateProcessWizard/wizardProgress';
import { STAGES } from '../ProcessAnnouncement/illustrations';
import { PROCESS_DEMO_URL } from './links';

/**
 * Stands in for the process list of someone who has never run a process: one
 * way into the setup wizard per process type, each opening past the type
 * question with that type picked.
 */
export function FirstProcessCard() {
  const t = useTranslations('decisions.firstProcess');
  const tWizard = useTranslations('decisions.createWizard');
  const headingId = useId();

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-2xl border bg-fade-teal px-4 pt-12 pb-8 sm:px-8"
    >
      <div className="mx-auto flex max-w-140 flex-col items-center text-center">
        <FannedStageIcons />
        <Header2 id={headingId} className="mt-6">
          {t('heading')}
        </Header2>
        <p className="mt-1 text-muted-foreground">{tWizard('typeHeading')}</p>
        <ul className="mt-6 flex w-full flex-col gap-2">
          {TYPE_OPTIONS.map(({ key, label }) => (
            <li key={key}>
              <ProcessTypeOption
                type={key}
                label={tWizard(label)}
                description={t(TYPE_DESCRIPTIONS[key])}
              />
            </li>
          ))}
        </ul>
        <p className="mt-6 flex flex-wrap items-center justify-center gap-2 text-sm">
          <ExternalLinkButton
            variant="link"
            size="inline"
            href={PROCESS_DEMO_URL}
          >
            {t('watchDemoAction')}
          </ExternalLinkButton>
          <span aria-hidden className="text-muted-foreground">
            ·
          </span>
          <ExternalLinkButton variant="link" size="inline" href={SUPPORT_URL}>
            {t('supportMaterialsAction')}
          </ExternalLinkButton>
        </p>
      </div>
    </section>
  );
}

const TYPE_DESCRIPTIONS = {
  grant: 'grantDescription',
  pb: 'pbDescription',
  other: 'otherDescription',
} as const satisfies Record<ProcessType, string>;

const FAN_TILT = [
  '-rotate-18 translate-y-3',
  '-rotate-6',
  'rotate-6',
  'rotate-18 translate-y-3',
];

function FannedStageIcons() {
  return (
    <div aria-hidden className="flex justify-center pb-3">
      {STAGES.map(({ id, Icon }, i) => (
        <span
          key={id}
          className="-mx-0.5 animate-float motion-reduce:animate-none"
          // Staggered across the 6s bob, so the tiles never move together.
          style={{ animationDelay: `${i * 1.5}s` }}
        >
          <span
            className={cn(
              'flex size-12 items-center justify-center rounded-xl bg-background text-primary shadow-lg ring-4 ring-background/60',
              FAN_TILT[i],
            )}
          >
            <Icon className="size-5" />
          </span>
        </span>
      ))}
    </div>
  );
}

function ProcessTypeOption({
  type,
  label,
  description,
}: {
  type: ProcessType;
  label: string;
  description: string;
}) {
  const pathname = usePathname();

  return (
    <Item
      variant="outline"
      size="xs"
      className="gap-3 border-input bg-background px-4 text-start hover:border-primary [a]:hover:bg-accent"
      render={
        <Link
          href={wizardPathForType(type)}
          onClick={() => saveWizardOrigin(pathname)}
        />
      }
    >
      <ItemContent className="gap-0">
        <ItemTitle>{label}</ItemTitle>
        <ItemDescription>{description}</ItemDescription>
      </ItemContent>
      <ItemActions className="text-muted-foreground">
        <LuChevronRight className="size-4.5 rtl:-scale-x-100" aria-hidden />
      </ItemActions>
    </Item>
  );
}
