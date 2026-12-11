'use client';

import { formatCurrency } from '@/utils/formatting';
import {
  type ProposalWithAggregates,
  RECOMMENDATION_OPTION,
  type RecommendationValue,
} from '@op/common/client';
import { useMediaQuery } from '@op/hooks';
import { Badge } from '@op/sense/Badge';
import { Skeleton } from '@op/sense/Skeleton';
import { StatusDot, type StatusDotIntent } from '@op/sense/StatusDot';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHeader,
} from '@op/sense/Table';
import { cn } from '@op/sense/lib/utils';
import { screens } from '@op/styles/constants';
import { LuRefreshCcw } from 'react-icons/lu';

import { Link, useTranslations } from '@/lib/i18n';

import { useAuthorName } from '@/components/decisions/useAuthorName';

import { AdvanceToggleButton } from '../selection/AdvanceToggleButton';
import { AwardCell, AwardColumnLabel } from '../selection/AwardCell';
import { ProposalRowMenu } from '../selection/ProposalRowMenu';
import { SelectionCard } from '../selection/SelectionCard';
import { SelectionCategoryChips } from '../selection/SelectionCategoryChips';
import type { ProposalAwards } from '../useProposalAwards';

const RECOMMENDATION_INTENT: Record<RecommendationValue, StatusDotIntent> = {
  yes: 'success',
  maybe: 'warning',
  no: 'danger',
};

export function ReviewSelectionTable({
  items,
  totalPoints,
  showScore,
  onAdvance,
  advancingIds,
  decisionSlug,
  showBudget: showBudgetColumn,
  awards,
}: {
  items: ProposalWithAggregates[];
  /** Maximum possible score from the rubric, e.g. 50 → header reads "Score (50pts)". */
  totalPoints: number;
  /** Rubrics without scored criteria always aggregate to 0, so hide the column. */
  showScore: boolean;
  onAdvance: (proposalId: string) => void;
  advancingIds: ReadonlySet<string>;
  /** Decision profile slug used to build per-proposal review summary links. */
  decisionSlug: string;
  /** Show the budget column. False when the proposal template collects no budget. */
  showBudget: boolean;
  awards?: ProposalAwards;
}) {
  const t = useTranslations();
  const formatAuthorName = useAuthorName();
  const isMobile = useMediaQuery(`(max-width: ${screens.md})`);
  const showBudget = showBudgetColumn && !awards;

  if (isMobile) {
    return (
      <ul
        className="flex flex-col gap-3"
        aria-label={t('decisions.proposals.allProposalsOption')}
      >
        {items.map((item) => {
          const advancing = advancingIds.has(item.proposal.id);
          return (
            <li key={item.proposal.id}>
              <ProposalCard
                item={item}
                advancing={advancing}
                showScore={showScore}
                onAdvance={() => onAdvance(item.proposal.id)}
                decisionSlug={decisionSlug}
                showBudget={showBudget}
                awards={awards}
              />
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <Table aria-label={t('decisions.proposals.allProposalsOption')}>
      <TableHeader>
        <TableRow>
          <TableHead scope="col" className="w-56">
            {t('decisions.proposals.proposalLabel')}
          </TableHead>
          {showBudget ? (
            <TableHead scope="col">{t('decisions.amountLabel')}</TableHead>
          ) : null}
          <TableHead scope="col">{t('decisions.categoryLabel')}</TableHead>
          <TableHead scope="col">
            {t('decisions.review.overallRecommendationLabel')}
          </TableHead>
          {showScore && (
            <TableHead scope="col">
              <span className="underline decoration-dotted">
                {t('decisions.review.scoreWithPoints', { pts: totalPoints })}
              </span>
            </TableHead>
          )}
          {awards ? (
            <TableHead scope="col" className="text-end">
              <AwardColumnLabel />
            </TableHead>
          ) : (
            <TableHead scope="col" className="w-28">
              <span className="sr-only">{t('decisions.advanceAction')}</span>
            </TableHead>
          )}
          <TableHead scope="col" className="w-11">
            <span className="sr-only">
              {t('decisions.proposals.proposalOptionsLabel')}
            </span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item) => {
          const advancing = advancingIds.has(item.proposal.id);
          const title = item.proposal.profile.name;
          const submitterName = formatAuthorName(item.proposal.submittedBy);
          const budget = item.proposal.proposalData.budget;

          return (
            <TableRow
              key={item.proposal.id}
              data-state={advancing ? 'selected' : undefined}
              className="group"
            >
              {/* The cell that names the row, so grid navigation can announce
                  which proposal a value belongs to. */}
              <TableRowHeader>
                <div className="flex flex-col items-start gap-2">
                  {item.aggregates.outOfDateReviewsCount > 0 && (
                    <OutOfDateReviewsBadge
                      outOfDateCount={item.aggregates.outOfDateReviewsCount}
                      submittedCount={item.aggregates.reviewsSubmittedCount}
                    />
                  )}
                  <div className="flex flex-col">
                    <Link
                      href={`/decisions/${decisionSlug}/proposal/${item.proposal.profileId}/reviews`}
                      className="line-clamp-1 text-base text-foreground"
                    >
                      <bdi>{title}</bdi>
                    </Link>
                    {submitterName && (
                      <span className="line-clamp-1 text-sm text-muted-foreground">
                        <bdi>{submitterName}</bdi>
                      </span>
                    )}
                  </div>
                </div>
              </TableRowHeader>
              {showBudget ? (
                <TableCell>
                  <span className="text-base">
                    {budget
                      ? formatCurrency(
                          budget.amount,
                          undefined,
                          budget.currency,
                        )
                      : '—'}
                  </span>
                </TableCell>
              ) : null}
              <TableCell>
                <SelectionCategoryChips
                  labels={item.categories.map((c) => c.label)}
                />
              </TableCell>
              <TableCell>
                <RecommendationCounts
                  counts={item.aggregates.overallRecommendationCount}
                />
              </TableCell>
              {showScore && (
                <TableCell>
                  <span className="text-base">
                    <ScoreText value={item.aggregates.averageScore} />
                  </span>
                </TableCell>
              )}
              <TableCell className={cn(awards && 'text-end')}>
                {awards ? (
                  <AwardCell
                    proposalId={item.proposal.id}
                    title={title}
                    amount={awards.amounts.get(item.proposal.id) ?? null}
                    requested={awards.getRequested(item.proposal.id)}
                    currency={awards.getCurrency(item.proposal.id)}
                    hasAdjusted={awards.hasAdjusted(item.proposal.id)}
                    isValid={awards.isValid(item.proposal.id)}
                    onAmountChange={awards.setAmount}
                    isSelected={advancing}
                    onToggle={onAdvance}
                  />
                ) : (
                  <AdvanceToggleButton
                    isSelected={advancing}
                    onPress={() => onAdvance(item.proposal.id)}
                    title={title}
                    className="w-28 justify-center"
                  />
                )}
              </TableCell>
              <TableCell>
                <ProposalRowMenu
                  proposal={item.proposal}
                  proposalHref={`/decisions/${decisionSlug}/proposal/${item.proposal.profileId}`}
                  isSelected={advancing}
                />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

export function ReviewSelectionTableSkeleton({
  showScore = true,
  showBudget = true,
}: {
  showScore?: boolean;
  showBudget?: boolean;
}) {
  return (
    <div className="flex w-full flex-col gap-2">
      <div className="flex w-full items-center justify-between border-b border-border py-2">
        <Skeleton className="h-4 w-20" />
        <div className="hidden gap-8 md:flex">
          {showBudget ? <Skeleton className="h-4 w-12" /> : null}
          <Skeleton className="h-4 w-16" />
          <Skeleton className="h-4 w-32" />
          {showScore && <Skeleton className="h-4 w-20" />}
          <Skeleton className="h-4 w-16" />
        </div>
      </div>
      {Array.from({ length: 4 }).map((_, i) => (
        <div
          key={i}
          className="flex w-full items-center justify-between gap-4 border-b border-border py-2"
        >
          <div className="flex flex-col gap-1">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-24" />
          </div>
          {showBudget ? (
            <Skeleton className="hidden h-4 w-12 md:block" />
          ) : null}
          <Skeleton className="hidden h-5 w-32 md:block" />
          <Skeleton className="hidden h-4 w-32 md:block" />
          {showScore && <Skeleton className="hidden h-4 w-12 md:block" />}
          <Skeleton className="h-8 w-28" />
        </div>
      ))}
    </div>
  );
}

function ProposalCard({
  item,
  advancing,
  showScore,
  onAdvance,
  decisionSlug,
  showBudget,
  awards,
}: {
  item: ProposalWithAggregates;
  advancing: boolean;
  showScore: boolean;
  onAdvance: () => void;
  decisionSlug: string;
  showBudget: boolean;
  awards?: ProposalAwards;
}) {
  const t = useTranslations();
  const formatAuthorName = useAuthorName();
  const title =
    item.proposal.profile.name || t('decisions.proposals.untitledProposal');
  const submitterName = formatAuthorName(item.proposal.submittedBy);
  const budget = item.proposal.proposalData.budget;

  return (
    <SelectionCard isSelected={advancing}>
      {item.aggregates.outOfDateReviewsCount > 0 && (
        <OutOfDateReviewsBadge
          outOfDateCount={item.aggregates.outOfDateReviewsCount}
          submittedCount={item.aggregates.reviewsSubmittedCount}
        />
      )}
      <div className="flex flex-col gap-1">
        <Link
          href={`/decisions/${decisionSlug}/proposal/${item.proposal.profileId}/reviews`}
          className="text-base text-foreground"
        >
          {title}
        </Link>
        {submitterName && (
          <span className="text-sm text-muted-foreground">{submitterName}</span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {showBudget && budget && (
          <span className="text-base">
            {formatCurrency(budget.amount, undefined, budget.currency)}
          </span>
        )}
        <SelectionCategoryChips labels={item.categories.map((c) => c.label)} />
      </div>

      <RecommendationCounts
        counts={item.aggregates.overallRecommendationCount}
      />

      <div
        className={cn(
          'flex items-center',
          showScore ? 'justify-between' : 'justify-end',
        )}
      >
        {showScore && (
          <span className="text-base">
            <ScoreText value={item.aggregates.averageScore} />
          </span>
        )}
        {awards ? (
          <AwardCell
            proposalId={item.proposal.id}
            title={title}
            amount={awards.amounts.get(item.proposal.id) ?? null}
            requested={awards.getRequested(item.proposal.id)}
            currency={awards.getCurrency(item.proposal.id)}
            hasAdjusted={awards.hasAdjusted(item.proposal.id)}
            isValid={awards.isValid(item.proposal.id)}
            onAmountChange={awards.setAmount}
            isSelected={advancing}
            onToggle={onAdvance}
            className="justify-start"
          />
        ) : (
          <AdvanceToggleButton
            isSelected={advancing}
            onPress={onAdvance}
            title={title}
          />
        )}
      </div>
    </SelectionCard>
  );
}

/** Marks a proposal whose submitted reviews do not all cover the same version. */
function OutOfDateReviewsBadge({
  outOfDateCount,
  submittedCount,
}: {
  outOfDateCount: number;
  submittedCount: number;
}) {
  const t = useTranslations();

  return (
    <Badge variant="warning">
      <LuRefreshCcw aria-hidden className="text-warning" />
      {t('decisions.review.reviewsOutOfDateShort', {
        n: outOfDateCount,
        total: submittedCount,
      })}
    </Badge>
  );
}

function RecommendationCounts({
  counts,
}: {
  counts: ProposalWithAggregates['aggregates']['overallRecommendationCount'];
}) {
  const t = useTranslations();

  return (
    <div className="flex flex-wrap items-center gap-4 text-base">
      {Object.values(RECOMMENDATION_OPTION).map((opt) => (
        <CountLabel
          key={opt.value}
          value={counts[opt.value] ?? 0}
          label={t(opt.label)}
          intent={RECOMMENDATION_INTENT[opt.value]}
        />
      ))}
    </div>
  );
}

function CountLabel({
  value,
  label,
  intent,
}: {
  value: number;
  label: string;
  intent: StatusDotIntent;
}) {
  return (
    <StatusDot intent={intent} className="text-base text-foreground">
      {value} {label}
    </StatusDot>
  );
}

function ScoreText({ value }: { value: number }) {
  const t = useTranslations();
  // Render with at most one decimal — most rubrics produce integers but
  // averageScore-derived values can drift; keep the column compact.
  const display = Number.isInteger(value) ? value.toString() : value.toFixed(1);
  return <>{t('decisions.review.ptsValue', { pts: display })}</>;
}
