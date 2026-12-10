'use client';

import { formatCurrency } from '@/utils/formatting';
import { Avatar, AvatarFallback, AvatarGroup } from '@op/sense/Avatar';
import { Badge } from '@op/sense/Badge';
import { Button } from '@op/sense/Button';
import { SegmentedProgress } from '@op/sense/SegmentedProgress';
import { cn } from '@op/sense/lib/utils';
import { useLocale } from 'next-intl';
import type { ComponentType, ReactNode } from 'react';
import type { IconType } from 'react-icons';
import {
  LuChartColumn,
  LuCheck,
  LuChevronDown,
  LuClock,
  LuDownload,
  LuFileText,
  LuListChecks,
  LuMousePointer2,
  LuSend,
  LuVote,
} from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

type StageId = 'collect' | 'review' | 'vote' | 'results';

interface Stage {
  id: StageId;
  /** On the intro's fanned tiles. */
  Icon: IconType;
  /** The picture's backdrop: one pastel wash per stage of a process. */
  background: string;
  Illustration: ComponentType;
}

/**
 * The stages of a process, in order, one slide each. The illustrations are
 * static, simplified pictures of the real screens. Their frame is hidden from
 * assistive tech and inert: the slide's heading and description carry the
 * meaning, so nothing in them is read or reachable.
 */
export const STAGES: Stage[] = [
  {
    id: 'collect',
    Icon: LuFileText,
    background: 'bg-wash-teal',
    Illustration: CollectIllustration,
  },
  {
    id: 'review',
    Icon: LuListChecks,
    background: 'bg-wash-yellow',
    Illustration: ReviewIllustration,
  },
  {
    id: 'vote',
    Icon: LuVote,
    background: 'bg-wash-red',
    Illustration: VoteIllustration,
  },
  {
    id: 'results',
    Icon: LuChartColumn,
    background: 'bg-wash-green',
    Illustration: ResultsIllustration,
  },
];

/** The sample proposal's budget, shown on the form and again on the ballot. */
const SHADE_TREES_BUDGET = 42_000;

function CollectIllustration() {
  const t = useTranslations('decisions.processAnnouncement');
  const locale = useLocale();

  return (
    <IllustrationCard>
      <span className="font-serif text-title">{t('sampleCollectTitle')}</span>
      <SampleField label={t('sampleTitleLabel')}>
        {t('sampleProposalName')}
      </SampleField>
      <div className="flex gap-2.5">
        <SampleField label={t('sampleCategoryLabel')} className="flex-1">
          <span className="flex-1 truncate">{t('sampleCategory')}</span>
          <LuChevronDown className="size-3 text-muted-foreground" />
        </SampleField>
        <SampleField
          label={t('sampleBudgetLabel')}
          className="w-32"
          focus="collaborator"
        >
          <span className="flex-1">
            {formatCurrency(SHADE_TREES_BUDGET, locale)}
          </span>
          <span className="flex items-center gap-0.5">
            <LuMousePointer2 className="size-3 fill-chart-5 text-background" />
            <span className="rounded-sm bg-chart-5 px-1.5 text-xs leading-4 text-primary-foreground">
              {t('sampleCollaborator')}
            </span>
          </span>
        </SampleField>
      </div>
      <SampleField label={t('sampleWhyLabel')} focus="self">
        <span className="py-2 leading-snug">
          {t('sampleWhy')}
          <span className="ms-px inline-block h-3.5 w-px animate-pulse bg-foreground align-middle motion-reduce:animate-none" />
        </span>
      </SampleField>
      <div className="flex items-center justify-between pt-1">
        <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <LuClock className="size-3.5" />
          {t('sampleClosesIn')}
        </span>
        <Button size="sm" tabIndex={-1}>
          <LuSend data-icon="inline-start" className="rtl:-scale-x-100" />
          {t('sampleSubmit')}
        </Button>
      </div>
    </IllustrationCard>
  );
}

const REVIEWERS = [
  { initials: 'AL', art: 'bg-primary' },
  { initials: 'BK', art: 'bg-chart-5' },
  { initials: 'CL', art: 'bg-chart-1' },
];

function ReviewIllustration() {
  const t = useTranslations('decisions.processAnnouncement');
  const criteria = [
    { label: t('sampleCriterionImpact'), score: 4 },
    { label: t('sampleCriterionFeasibility'), score: 3 },
    { label: t('sampleCriterionBudget'), score: 5 },
  ];

  return (
    <IllustrationCard className="gap-0">
      <div className="flex items-baseline justify-between gap-3 pb-2">
        <span className="font-serif text-title">{t('sampleProposalName')}</span>
        <span className="text-sm text-muted-foreground">
          {t('sampleScore', { score: 12, total: 15 })}
        </span>
      </div>
      {criteria.map(({ label, score }) => (
        <div
          key={label}
          className="flex items-center justify-between gap-3 border-b py-3"
        >
          <span className="text-sm font-strong">{label}</span>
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
      <div className="flex items-center justify-between gap-3 pt-3">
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
    </IllustrationCard>
  );
}

function VoteIllustration() {
  const t = useTranslations('decisions.processAnnouncement');
  const locale = useLocale();
  const items = [
    {
      name: t('sampleProposalName'),
      amount: formatCurrency(SHADE_TREES_BUDGET, locale),
      isPicked: true,
      art: 'bg-tealGreen',
    },
    {
      name: t('sampleLibraryNook'),
      amount: formatCurrency(25_000, locale),
      isPicked: true,
      art: 'bg-orangePurple',
    },
    {
      name: t('sampleYouthSoccer'),
      amount: formatCurrency(18_000, locale),
      isPicked: false,
      art: 'bg-blueGreen',
    },
  ];

  return (
    <IllustrationCard className="pb-0">
      <div className="flex items-baseline justify-between">
        <span className="font-serif text-title">{t('sampleBallotTitle')}</span>
        <span className="text-sm text-muted-foreground">
          {t('sampleBudgetUsed')}
        </span>
      </div>
      <SegmentedProgress
        className="-mt-1"
        max={100}
        segments={[
          { id: 'shade-trees', value: 42 },
          { id: 'library-nook', value: 25 },
        ]}
      />
      {items.map((item) => (
        <BallotRow key={item.name} {...item} />
      ))}
      {/* Cut off by the card's edge: there's more to scroll to. */}
      <div className="-mb-3 h-9 overflow-hidden mask-b-from-0%">
        <BallotRow
          name={t('sampleCommunityGarden')}
          amount={formatCurrency(30_000, locale)}
          isPicked={false}
          art="bg-yellowOrange"
        />
      </div>
    </IllustrationCard>
  );
}

function ResultsIllustration() {
  const t = useTranslations('decisions.processAnnouncement');
  const rows = [
    { name: t('sampleLibraryNook'), votes: 796 },
    { name: t('sampleProposalName'), votes: 719 },
    { name: t('sampleParkLighting'), votes: 487 },
  ];

  return (
    <IllustrationCard className="gap-0 pb-2">
      <div className="flex items-center justify-between pb-1">
        <span className="font-serif text-title">{t('sampleFundedTitle')}</span>
        <Button variant="outline" size="sm" tabIndex={-1}>
          <LuDownload data-icon="inline-start" />
          {t('sampleExport')}
        </Button>
      </div>
      {rows.map(({ name, votes }, i) => (
        <div
          key={name}
          className={cn(
            'flex items-center gap-3 py-2.5',
            i < rows.length - 1 && 'border-b',
          )}
        >
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm">{name}</span>
            <span className="text-xs text-muted-foreground">
              {t('sampleVotes', { count: votes })}
            </span>
          </span>
          <Badge variant="success" size="md">
            <LuCheck data-icon="inline-start" />
            {t('sampleFunded')}
          </Badge>
        </div>
      ))}
    </IllustrationCard>
  );
}

function IllustrationCard({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex w-full max-w-sm flex-col gap-3 rounded-xl border bg-background p-5 shadow-xl',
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
  focus,
  className,
  children,
}: {
  label: string;
  focus?: 'self' | 'collaborator';
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      <span className="text-xs font-strong">{label}</span>
      <span
        className={cn(
          'relative flex min-h-8 items-center gap-2 rounded-md border border-input px-2.5 text-sm',
          focus === 'self' && 'border-primary ring-3 ring-ring/20',
          focus === 'collaborator' && 'border-chart-5 ring-3 ring-chart-5/15',
        )}
      >
        {children}
      </span>
    </div>
  );
}

function BallotRow({
  name,
  amount,
  isPicked,
  art,
}: {
  name: string;
  amount: string;
  isPicked: boolean;
  art: string;
}) {
  return (
    <div
      className={cn(
        'flex items-center gap-2.5 rounded-lg border p-2',
        isPicked && 'border-accent-border bg-accent',
      )}
    >
      <span className={cn('size-9 shrink-0 rounded-md', art)} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-strong">{name}</span>
        <span className="text-xs text-muted-foreground">{amount}</span>
      </span>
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
