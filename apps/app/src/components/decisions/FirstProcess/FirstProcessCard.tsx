'use client';

import type { ProcessType } from '@op/common/client';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from '@op/sense/Item';
import { cn } from '@op/sense/lib/utils';
import { type ReactNode, useId } from 'react';
import type { IconType } from 'react-icons';
import {
  LuChartColumn,
  LuChevronRight,
  LuFileText,
  LuListChecks,
  LuVote,
} from 'react-icons/lu';

import { Link, usePathname, useTranslations } from '@/lib/i18n';

import { ButtonLink } from '@/components/ButtonLink';
import { SUPPORT_URL } from '@/components/SupportLink';

import { wizardPathForType } from '../CreateProcessWizard/typeLink';
import { saveWizardOrigin } from '../CreateProcessWizard/wizardProgress';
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
        <h2 id={headingId} className="mt-6 font-serif text-title">
          {t('heading')}
        </h2>
        <p className="mt-1 text-muted-foreground">{tWizard('typeHeading')}</p>
        <ul className="mt-6 flex w-full flex-col gap-2">
          {PROCESS_TYPE_OPTIONS.map(({ type, label, description }) => (
            <li key={type}>
              <ProcessTypeOption
                type={type}
                label={tWizard(label)}
                description={t(description)}
              />
            </li>
          ))}
        </ul>
        <p className="mt-6 flex flex-wrap items-center justify-center gap-2 text-sm">
          <ExternalLink href={PROCESS_DEMO_URL}>
            {t('watchDemoAction')}
          </ExternalLink>
          <span aria-hidden className="text-muted-foreground">
            ·
          </span>
          <ExternalLink href={SUPPORT_URL}>
            {t('supportMaterialsAction')}
          </ExternalLink>
        </p>
      </div>
    </section>
  );
}

const PROCESS_TYPE_OPTIONS = [
  {
    type: 'grant',
    label: 'grantTypeLabel',
    description: 'grantDescription',
  },
  { type: 'pb', label: 'pbTypeLabel', description: 'pbDescription' },
  {
    type: 'other',
    label: 'otherTypeLabel',
    description: 'otherDescription',
  },
] as const satisfies readonly {
  type: ProcessType;
  label: string;
  description: string;
}[];

/** One stage of a process each, fanned out from the centre. */
const STAGE_ICONS: { Icon: IconType; tilt: string }[] = [
  { Icon: LuFileText, tilt: '-rotate-18 translate-y-3' },
  { Icon: LuListChecks, tilt: '-rotate-6' },
  { Icon: LuVote, tilt: 'rotate-6' },
  { Icon: LuChartColumn, tilt: 'rotate-18 translate-y-3' },
];

function FannedStageIcons() {
  return (
    <div aria-hidden className="flex justify-center pb-3">
      {STAGE_ICONS.map(({ Icon, tilt }, i) => (
        <span
          key={i}
          className="-mx-0.5 animate-float motion-reduce:animate-none"
          // Staggered across the 6s bob, so the tiles never move together.
          style={{ animationDelay: `${i * 1.5}s` }}
        >
          <span
            className={cn(
              'flex size-12 items-center justify-center rounded-xl bg-background text-primary shadow-lg ring-4 ring-background/60',
              tilt,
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
      className="gap-3 border-input bg-background px-4 text-start transition-[border-color,box-shadow] hover:border-primary hover:ring-3 hover:ring-primary/10 [a]:hover:bg-background"
      render={
        <Link
          href={wizardPathForType(type)}
          onClick={() => saveWizardOrigin(pathname)}
        />
      }
    >
      <ItemContent className="gap-0">
        <ItemTitle className="font-normal">{label}</ItemTitle>
        <ItemDescription className="text-sm">{description}</ItemDescription>
      </ItemContent>
      <ItemActions className="text-muted-foreground">
        <LuChevronRight className="size-4.5 rtl:-scale-x-100" aria-hidden />
      </ItemActions>
    </Item>
  );
}

/** A link that opens in a new tab and says so. */
function ExternalLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  const t = useTranslations();

  return (
    <ButtonLink
      href={href}
      target="_blank"
      rel="noreferrer"
      variant="link"
      size="inline"
      className="text-sm font-normal underline"
    >
      {children}
      <span className="sr-only"> {t('shell.newTabHint')}</span>
    </ButtonLink>
  );
}
