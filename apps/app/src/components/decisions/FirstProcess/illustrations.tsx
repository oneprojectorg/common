'use client';

import { Avatar, AvatarFallback, AvatarGroup } from '@op/sense/Avatar';
import { Button } from '@op/sense/Button';
import { SegmentedProgress } from '@op/sense/SegmentedProgress';
import { cn } from '@op/sense/lib/utils';
import { useLocale } from 'next-intl';
import type { ReactNode } from 'react';
import { LuCheck } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

/**
 * Three stages of a process, fanned like cards in a hand: reviewing, the
 * submission form, and the ballot. They are static, simplified pictures of the
 * real screens, drawn from the process announcement's illustrations. The whole
 * picture is hidden from assistive tech and inert: the heading beside it
 * carries the meaning.
 */
export function FannedProcessSamples() {
  return (
    // The container query sizes everything inside by the box's width, not
    // the screen's: the narrower the box, the smaller the cards and the more
    // they tuck behind the middle one. Each height leaves the tilted side
    // cards clear of the heading below.
    <div aria-hidden inert className="@container w-full max-w-155">
      <div className="relative flex h-44 items-center justify-center @xs:h-48 @md:h-60 @xl:h-65">
        <div className="absolute inset-x-16 top-1/2 -bottom-8 rounded-full bg-glow-brand opacity-20 blur-3xl" />
        <div className="relative flex scale-60 items-center @xs:scale-70 @md:scale-90 @xl:scale-100">
          <SampleTile className="z-10 translate-y-5 -rotate-8 bg-wash-yellow rtl:rotate-8">
            <ReviewSample />
          </SampleTile>
          <SampleTile className="z-30 bg-wash-teal">
            <SubmitSample />
          </SampleTile>
          <SampleTile className="z-20 translate-y-5 rotate-8 bg-wash-red rtl:-rotate-8">
            <BallotSample />
          </SampleTile>
        </div>
      </div>
    </div>
  );
}

/** The sample proposal's budget, shown on the ballot. */
const SHADE_TREES_BUDGET = 42_000;
const BALLOT_BUDGET = 100_000;

const REVIEWERS = [
  { initials: 'AL', art: 'bg-primary' },
  { initials: 'BK', art: 'bg-chart-5' },
  { initials: 'CL', art: 'bg-chart-1' },
];

function ReviewSample() {
  const t = useTranslations('decisions.firstProcess');
  const criteria = [
    { label: t('sampleCriterionImpact'), score: 4 },
    { label: t('sampleCriterionFeasibility'), score: 3 },
    { label: t('sampleCriterionFit'), score: 5 },
  ];

  return (
    <SampleCard className="scale-60">
      <span className="font-serif text-title">{t('sampleReviewTitle')}</span>
      {criteria.map(({ label, score }) => (
        <div key={label} className="flex items-center justify-between gap-3">
          <span>{label}</span>
          <span className="flex gap-1.5">
            {Array.from({ length: 5 }, (_, i) => (
              <span
                key={i}
                className={cn(
                  'size-3.5 rounded-full',
                  i < score ? 'bg-primary' : 'border-2 border-accent-border',
                )}
              />
            ))}
          </span>
        </div>
      ))}
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-muted-foreground">
          {t('sampleReviewers')}
        </span>
        <AvatarGroup className="-space-x-1">
          {REVIEWERS.map(({ initials, art }) => (
            <Avatar key={initials} className="size-7">
              <AvatarFallback
                className={cn(
                  'text-xs font-strong text-primary-foreground',
                  art,
                )}
              >
                {initials}
              </AvatarFallback>
            </Avatar>
          ))}
        </AvatarGroup>
      </div>
    </SampleCard>
  );
}

function SubmitSample() {
  const t = useTranslations('decisions.firstProcess');

  return (
    <SampleCard className="scale-50">
      <span className="font-serif text-title">{t('sampleSubmitTitle')}</span>
      <SampleField label={t('sampleTitleLabel')}>
        {t('sampleProposalName')}
      </SampleField>
      <SampleField label={t('sampleWhyLabel')} isFocused>
        <span className="py-2 leading-snug">{t('sampleWhy')}</span>
      </SampleField>
      <Button size="sm" tabIndex={-1} className="self-end">
        {t('sampleSubmit')}
      </Button>
    </SampleCard>
  );
}

function BallotSample() {
  const t = useTranslations('decisions.firstProcess');
  const locale = useLocale();
  const libraryNookBudget = 25_000;

  return (
    <SampleCard className="scale-60">
      <span className="font-serif text-title">{t('sampleBallotTitle')}</span>
      <div className="flex items-baseline justify-between gap-3 text-sm text-muted-foreground">
        <span>{t('sampleBudgetUsed')}</span>
        <span>
          {t('sampleBudgetOf', {
            used: formatCompactCurrency(
              SHADE_TREES_BUDGET + libraryNookBudget,
              locale,
            ),
            total: formatCompactCurrency(BALLOT_BUDGET, locale),
          })}
        </span>
      </div>
      <SegmentedProgress
        max={BALLOT_BUDGET}
        segments={[
          { id: 'shade-trees', value: SHADE_TREES_BUDGET },
          { id: 'library-nook', value: libraryNookBudget },
        ]}
      />
      <BallotRow name={t('sampleProposalName')} isPicked />
      <BallotRow name={t('sampleLibraryNook')} isPicked={false} />
    </SampleCard>
  );
}

/** The pastel frame each sample sits in, tilted by its place in the fan. */
function SampleTile({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'relative -mx-10 flex h-44 w-50 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-4 border-background shadow-xl @md:-mx-8 @xl:-mx-6',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** A real-size card, shrunk to fit its tile so its type keeps its proportions. */
function SampleCard({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex w-72 shrink-0 flex-col gap-3 rounded-xl border bg-background p-5 text-start shadow-lg',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** A form field's look, without a control: nothing here can be typed in. */
function SampleField({
  label,
  isFocused = false,
  children,
}: {
  label: string;
  isFocused?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-xs font-strong">{label}</span>
      <span
        className={cn(
          'flex min-h-8 items-center rounded-md border border-input px-2.5 text-sm',
          isFocused && 'border-primary ring-3 ring-ring/20',
        )}
      >
        {children}
      </span>
    </div>
  );
}

function BallotRow({ name, isPicked }: { name: string; isPicked: boolean }) {
  return (
    <div
      className={cn(
        'flex items-center gap-2.5 rounded-lg border px-3 py-2',
        isPicked && 'border-accent-border bg-accent',
      )}
    >
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <span
        className={cn(
          'flex size-4.5 items-center justify-center rounded-sm',
          isPicked ? 'bg-primary' : 'border-2 border-input',
        )}
      >
        {isPicked ? (
          <LuCheck className="size-3 text-primary-foreground" />
        ) : null}
      </span>
    </div>
  );
}

/** "$67K": the ballot's budget line is too narrow for full amounts. */
function formatCompactCurrency(amount: number, locale: string) {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    notation: 'compact',
  }).format(amount);
}
