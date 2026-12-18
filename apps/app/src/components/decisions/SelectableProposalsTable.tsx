'use client';

import { useIsBelow } from '@/hooks/useIsBelow';
import { formatCurrency } from '@/utils/formatting';
import type {
  MoneyAmount,
  Proposal,
  SelectionCountRow,
} from '@op/common/client';
import { Badge, BadgeNumber } from '@op/sense/Badge';
import { Button } from '@op/sense/Button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@op/sense/Table';
import { Tooltip, TooltipContent, TooltipTrigger } from '@op/sense/Tooltip';
import { cn } from '@op/sense/lib/utils';
import { type ReactNode, memo, useState } from 'react';
import { LuChevronDown, LuInfo, LuStepForward } from 'react-icons/lu';

import { Link, useTranslations } from '@/lib/i18n';

import { useAuthorName } from '@/components/decisions/useAuthorName';

import { formatBallotAmount } from './ballot';
import { AdvanceToggleButton } from './selection/AdvanceToggleButton';
import { AwardCell, AwardColumnLabel } from './selection/AwardCell';
import { ProposalRowMenu } from './selection/ProposalRowMenu';
import { SelectionCard } from './selection/SelectionCard';
import { SelectionCategoryChips } from './selection/SelectionCategoryChips';
import { resolvePresentationFields } from './selection/proposalPresentation';
import type { ProposalAwards } from './useProposalAwards';

interface SelectableProposalsTableProps {
  proposals: Proposal[];
  selectedIds: string[];
  /** Must be referentially stable, or the row memoization is defeated. */
  onToggle: (proposalId: string) => void;
  getProposalHref?: (proposal: Proposal) => string;
  /** Show the per-proposal vote count column. Only used by the final-phase view. */
  showVotes?: boolean;
  /**
   * The selection pipeline's count by proposal id. With any, the table shows
   * the count's columns in place of budget, category and votes.
   */
  count?: ReadonlyMap<string, SelectionCountRow>;
  /** The list follows the count, so the budget line can be drawn in it. */
  isCountOrder?: boolean;
  /** Show the budget column. False when the proposal template collects no budget. */
  showBudget?: boolean;
  /** Offer Edit in the row menu. Proposals can't be edited in the results phase. */
  canEditProposals?: boolean;
  /** The process's currency, for amounts no proposal budget prices. */
  currency: string;
  awards?: ProposalAwards;
}

// Flattened per-row scalars, so the memoized row only re-renders when its own
// amount or validity changes — not on every keystroke in another row.
interface RowAward {
  amount: number | null;
  requested: MoneyAmount | undefined;
  currency: string;
  hasAdjusted: boolean;
  isValid: boolean;
  onAmountChange: (proposalId: string, amount: number | null) => void;
}

interface SelectableRowProps {
  proposal: Proposal;
  isSelected: boolean;
  href: string | undefined;
  showVotes: boolean;
  /** Whether the table shows the count's columns at all. */
  showCount: boolean;
  /** The count ran a budget, so it has costs, skips and a budget line. */
  showCost: boolean;
  /** Undefined for a proposal the count never walked. */
  count: SelectionCountRow | undefined;
  /** The count passed it over for cost and took a later proposal. */
  isSkipped: boolean;
  /** What this proposal's own amounts are in. */
  currency: string;
  /** What the budget the count measured against is in. */
  processCurrency: string;
  showBudget: boolean;
  canEditProposals: boolean;
  onToggle: (proposalId: string) => void;
  awardAmount?: number | null;
  awardRequested?: MoneyAmount;
  awardCurrency?: string;
  awardHasAdjusted?: boolean;
  awardIsValid?: boolean;
  onAwardChange?: (proposalId: string, amount: number | null) => void;
}

export const SelectableProposalsTable = ({
  proposals,
  selectedIds,
  onToggle,
  getProposalHref,
  showVotes: showVotesColumn = false,
  count,
  isCountOrder = false,
  showBudget: showBudgetColumn = true,
  canEditProposals = true,
  currency: processCurrency,
  awards,
}: SelectableProposalsTableProps) => {
  const t = useTranslations();
  const isBelowMd = useIsBelow('md');
  const selectedSet = new Set(selectedIds);
  const showCount = (count?.size ?? 0) > 0;
  const showCost = [...(count?.values() ?? [])].some(
    (row) => row.cost !== undefined,
  );
  const showBudget = showBudgetColumn && !awards && !showCount;
  const showVotes = showVotesColumn && !showCount;
  // Proposal, award or select, and options; then what each mode adds: place
  // and the count figures, or category with budget and votes.
  const columnCount =
    3 +
    (showCount ? (showCost ? 5 : 4) : 1) +
    (showBudget ? 1 : 0) +
    (showVotes ? 1 : 0);
  const [isBelowLineShown, setIsBelowLineShown] = useState(false);
  // The place of the last proposal the count selected.
  const budgetLine = Math.max(
    0,
    ...[...(count?.values() ?? [])]
      .filter((row) => row.isSelected)
      .map((row) => row.position),
  );
  const lineRow = [...(count?.values() ?? [])].find(
    (row) => row.position === budgetLine,
  );
  const budgetLineLabel =
    lineRow?.budgetAvailable !== undefined && lineRow.cost !== undefined
      ? t('decisions.review.budgetLineLabel', {
          left: formatCountAmount({
            amount: lineRow.budgetAvailable - lineRow.cost,
            unit: lineRow.unit,
            currency: processCurrency,
          }),
        })
      : undefined;
  const isBelowLine = (proposal: Proposal) =>
    (count?.get(proposal.id)?.position ?? Infinity) > budgetLine;
  const drawsBudgetLine = isCountOrder && showCost && budgetLine > 0;
  const aboveLine = drawsBudgetLine
    ? proposals.filter((proposal) => !isBelowLine(proposal))
    : proposals;
  const belowLine = drawsBudgetLine ? proposals.filter(isBelowLine) : [];
  // A selected proposal is never folded: confirming acts on it.
  const foldable = belowLine.filter(
    (proposal) => !selectedSet.has(proposal.id),
  );
  const budgetLineToggle =
    foldable.length > 0 ? (
      <Button
        variant="outline"
        title={budgetLineLabel}
        aria-expanded={isBelowLineShown}
        onClick={() => setIsBelowLineShown((shown) => !shown)}
      >
        {t(
          isBelowLineShown
            ? 'decisions.review.hideBelowBudgetLine'
            : 'decisions.review.showBelowBudgetLine',
          { count: foldable.length },
        )}
        <LuChevronDown
          aria-hidden
          className={cn(
            'transition-transform motion-reduce:transition-none',
            isBelowLineShown && 'rotate-180',
          )}
        />
      </Button>
    ) : null;
  const shownBelowLine = isBelowLineShown
    ? belowLine
    : belowLine.filter((proposal) => selectedSet.has(proposal.id));

  const rowProps = (proposal: Proposal): SelectableRowProps => ({
    proposal,
    isSelected: selectedSet.has(proposal.id),
    href: getProposalHref?.(proposal),
    showVotes,
    showCount,
    showCost,
    count: count?.get(proposal.id),
    isSkipped:
      count?.get(proposal.id)?.isSelected === false && !isBelowLine(proposal),
    currency: awards?.getCurrency(proposal.id) ?? processCurrency,
    processCurrency,
    showBudget,
    canEditProposals,
    onToggle,
    ...(awards
      ? {
          awardAmount: awards.amounts.get(proposal.id) ?? null,
          awardRequested: awards.getRequested(proposal.id),
          awardCurrency: awards.getCurrency(proposal.id),
          awardHasAdjusted: awards.hasAdjusted(proposal.id),
          awardIsValid: awards.isValid(proposal.id),
          onAwardChange: awards.setAmount,
        }
      : {}),
  });

  if (isBelowMd) {
    return (
      <ul
        className="flex flex-col gap-3"
        aria-label={t('decisions.review.eligibleProposalsHeading')}
      >
        {aboveLine.map((proposal) => (
          <li key={proposal.id}>
            <SelectableProposalCard {...rowProps(proposal)} />
          </li>
        ))}
        {belowLine.length > 0 ? (
          <li className="flex justify-center border-t border-input pt-3">
            {budgetLineToggle ?? (
              <span className="sr-only">{budgetLineLabel}</span>
            )}
          </li>
        ) : null}
        {shownBelowLine.map((proposal) => (
          <li key={proposal.id}>
            <SelectableProposalCard {...rowProps(proposal)} />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <Table
      aria-label={t('decisions.review.eligibleProposalsHeading')}
      className="w-full"
    >
      <TableHeader>
        <TableRow>
          {showCount ? (
            <TableHead className="w-12">
              <span aria-hidden>#</span>
              <span className="sr-only">
                {t('decisions.review.placeLabel')}
              </span>
            </TableHead>
          ) : null}
          <TableHead>{t('decisions.proposals.proposalLabel')}</TableHead>
          {showBudget ? (
            <TableHead>{t('decisions.amountLabel')}</TableHead>
          ) : null}
          {showCount ? (
            <>
              <CountHead
                label={t('decisions.review.pointsLabel')}
                hint={t('decisions.review.pointsHint')}
              />
              <CountHead
                label={t('decisions.review.votersLabel')}
                hint={t('decisions.review.votersHint')}
              />
              <CountHead
                label={t('decisions.review.rankedFirstLabel')}
                hint={t('decisions.review.rankedFirstHint')}
              />
              {showCost ? (
                <CountHead label={t('decisions.review.costLabel')} />
              ) : null}
            </>
          ) : (
            <TableHead>{t('decisions.categoryLabel')}</TableHead>
          )}
          {showVotes ? (
            <TableHead>{t('decisions.review.votesLabel')}</TableHead>
          ) : null}
          {awards ? (
            <TableHead className="text-end">
              <AwardColumnLabel />
            </TableHead>
          ) : (
            <TableHead className="w-32 text-end">
              <span className="sr-only">
                {t('decisions.proposals.selectProposalLabel')}
              </span>
            </TableHead>
          )}
          <TableHead className="w-11">
            <span className="sr-only">
              {t('decisions.proposals.proposalOptionsLabel')}
            </span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {aboveLine.map((proposal) => (
          <SelectableProposalRow key={proposal.id} {...rowProps(proposal)} />
        ))}
      </TableBody>
      {belowLine.length > 0 ? (
        // Its own body: the last row above drops its hairline, so the budget
        // line is the one rule between the two.
        <TableBody className="border-t border-input">
          <TableRow className="border-0 hover:bg-transparent">
            <TableCell
              colSpan={columnCount}
              className={cn('text-center', budgetLineToggle ? 'py-4' : 'p-0')}
            >
              {/* The toggle carries the label as its title. */}
              {budgetLineToggle ?? (
                <span className="sr-only">{budgetLineLabel}</span>
              )}
            </TableCell>
          </TableRow>
          {shownBelowLine.map((proposal) => (
            <SelectableProposalRow key={proposal.id} {...rowProps(proposal)} />
          ))}
        </TableBody>
      ) : null}
    </Table>
  );
};

const rowAward = (props: SelectableRowProps): RowAward | undefined =>
  props.onAwardChange
    ? {
        amount: props.awardAmount ?? null,
        requested: props.awardRequested,
        currency: props.awardCurrency ?? '',
        hasAdjusted: props.awardHasAdjusted ?? false,
        isValid: props.awardIsValid ?? false,
        onAmountChange: props.onAwardChange,
      }
    : undefined;

const SelectableProposalRow = memo(function SelectableProposalRow(
  props: SelectableRowProps,
) {
  const {
    proposal,
    isSelected,
    href,
    showVotes,
    showCount,
    showCost,
    count,
    isSkipped,
    currency,
    showBudget,
    canEditProposals,
    onToggle,
  } = props;
  const t = useTranslations();
  const formatAuthorName = useAuthorName();
  const award = rowAward(props);
  const fields = resolvePresentationFields({
    proposal,
    formatAuthorName,
    defaultTitle: t('decisions.proposals.untitledProposal'),
  });
  // A skipped row reads as passed over until the admin advances it.
  const isMuted = isSkipped && !isSelected;

  return (
    <TableRow className="group">
      {showCount ? (
        <TableCell>
          {count ? (
            <PlaceBadge place={count.position} isMuted={isMuted} />
          ) : (
            <span className="text-sm text-muted-foreground">—</span>
          )}
        </TableCell>
      ) : null}
      <TableCell>
        <div className="flex flex-col">
          {href ? (
            <Link
              href={href}
              className={cn(
                'text-base hover:underline',
                isMuted ? 'text-muted-foreground' : 'text-foreground',
              )}
            >
              <bdi>{fields.title}</bdi>
            </Link>
          ) : (
            <span
              className={cn('text-base', isMuted && 'text-muted-foreground')}
            >
              <bdi>{fields.title}</bdi>
            </span>
          )}
          {fields.submitterName ? (
            <span className="text-sm text-muted-foreground">
              {fields.submitterName}
            </span>
          ) : null}
          <CountNotes {...props} />
        </div>
      </TableCell>
      {showBudget ? (
        <TableCell>
          {fields.budget ? (
            <span className="text-base">{fields.budget}</span>
          ) : (
            <span className="text-sm text-muted-foreground">—</span>
          )}
        </TableCell>
      ) : null}
      {showCount ? (
        <>
          <CountCell isMuted={isMuted}>{count?.rankPoints}</CountCell>
          <CountCell isMuted={isMuted}>{count?.voteCount}</CountCell>
          <CountCell isMuted={isMuted}>{count?.firstRankCount}</CountCell>
          {showCost ? (
            <CountCell isMuted={isMuted}>
              {count?.cost !== undefined
                ? formatCountAmount({
                    amount: count.cost,
                    unit: count.unit,
                    currency,
                  })
                : null}
            </CountCell>
          ) : null}
        </>
      ) : (
        <TableCell>
          <SelectionCategoryChips labels={fields.categories} />
        </TableCell>
      )}
      {showVotes ? (
        <TableCell>
          <span className="text-base">
            {t('decisions.review.votesCount', {
              count: proposal.voteCount ?? 0,
            })}
          </span>
        </TableCell>
      ) : null}
      <TableCell className="text-end">
        {award ? (
          <AwardCell
            proposalId={proposal.id}
            title={fields.title}
            {...award}
            isSelected={isSelected}
            onToggle={onToggle}
          />
        ) : (
          <AdvanceToggleButton
            isSelected={isSelected}
            title={fields.title}
            onPress={() => onToggle(proposal.id)}
            className="ms-auto"
          />
        )}
      </TableCell>
      <TableCell>
        <ProposalRowMenu
          proposal={proposal}
          proposalHref={canEditProposals ? href : undefined}
          isSelected={isSelected}
        />
      </TableCell>
    </TableRow>
  );
});

const SelectableProposalCard = memo(function SelectableProposalCard(
  props: SelectableRowProps,
) {
  const {
    proposal,
    isSelected,
    href,
    showVotes,
    showCount,
    count,
    currency,
    showBudget,
    onToggle,
  } = props;
  const t = useTranslations();
  const formatAuthorName = useAuthorName();
  const award = rowAward(props);
  const fields = resolvePresentationFields({
    proposal,
    formatAuthorName,
    defaultTitle: t('decisions.proposals.untitledProposal'),
  });

  return (
    <SelectionCard isSelected={isSelected}>
      <CardHeading
        title={fields.title}
        href={href}
        submitterName={fields.submitterName}
      />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {showBudget && fields.budget ? (
          <span className="text-base">{fields.budget}</span>
        ) : null}
        {showCount ? null : (
          <SelectionCategoryChips labels={fields.categories} />
        )}
        {count ? (
          <CountStats
            count={count}
            currency={currency}
            isMuted={Boolean(props.isSkipped) && !isSelected}
          />
        ) : null}
        {showVotes ? (
          <span className="text-sm text-muted-foreground">
            {t('decisions.review.votesCount', {
              count: proposal.voteCount ?? 0,
            })}
          </span>
        ) : null}
      </div>
      <CountNotes {...props} />

      {award ? (
        <AwardCell
          proposalId={proposal.id}
          title={fields.title}
          {...award}
          isSelected={isSelected}
          onToggle={onToggle}
          className="justify-start"
        />
      ) : (
        <AdvanceToggleButton
          isSelected={isSelected}
          title={fields.title}
          onPress={() => onToggle(proposal.id)}
          className="w-full"
        />
      )}
    </SelectionCard>
  );
});

/** A proposal's place in the count's order, on a round badge. */
const PlaceBadge = ({
  place,
  isMuted,
}: {
  place: number;
  isMuted: boolean;
}) => (
  <BadgeNumber
    variant="secondary"
    className={cn(
      'text-sm font-normal tabular-nums',
      isMuted && 'bg-muted text-muted-foreground',
    )}
  >
    {place}
  </BadgeNumber>
);

/** A count figure; a dash for a proposal the count never walked. */
const CountCell = ({
  isMuted,
  children,
}: {
  isMuted: boolean;
  children: ReactNode;
}) => (
  <TableCell
    className={cn('text-end tabular-nums', isMuted && 'text-muted-foreground')}
  >
    {children ?? <span className="text-sm text-muted-foreground">—</span>}
  </TableCell>
);

const CountHead = ({ label, hint }: { label: string; hint?: string }) => (
  // Named outright, or the hint button's name would run into the column's.
  <TableHead aria-label={label} className="text-end">
    {label}
    {hint ? <ColumnHint column={label}>{hint}</ColumnHint> : null}
  </TableHead>
);

/**
 * An info button beside a column header; hovering or focusing it explains the
 * column. The button is named for the column and described by the hint, so
 * the sentence does not become part of the header's name.
 */
function ColumnHint({
  column,
  children,
}: {
  column: string;
  children: string;
}) {
  const t = useTranslations();

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('decisions.review.columnHintLabel', { column })}
            aria-description={children}
            className="ms-0.5 align-middle text-muted-foreground"
          >
            <LuInfo aria-hidden className="size-4" />
          </Button>
        }
      />
      <TooltipContent
        side="bottom"
        align="end"
        className="max-w-60 text-start whitespace-normal"
      >
        {children}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Under the title: where the admin's selection departs from the count, then
 * why the count passed the proposal over.
 */
const CountNotes = ({
  showCost,
  count,
  isSelected,
  isSkipped,
  currency,
  processCurrency,
}: SelectableRowProps) => {
  const t = useTranslations('decisions.review');
  const countSelected = count?.isSelected ?? false;

  // A count with no budget takes every proposal, so there is nothing to depart from.
  if (!showCost) {
    return null;
  }

  return (
    <>
      {countSelected !== isSelected ? (
        <span className="mt-1 text-sm font-strong text-accent-foreground">
          {t(countSelected ? 'countSelectedNote' : 'countNotSelectedNote')}
        </span>
      ) : null}
      {isSkipped &&
      count?.cost !== undefined &&
      count.budgetAvailable !== undefined ? (
        <SkippedNote
          cost={count.cost}
          budgetAvailable={count.budgetAvailable}
          unit={count.unit}
          currency={currency}
          processCurrency={processCurrency}
        />
      ) : null}
    </>
  );
};

const SkippedNote = ({
  cost,
  budgetAvailable,
  unit,
  currency,
  processCurrency,
}: {
  cost: number;
  budgetAvailable: number;
  unit: SelectionCountRow['unit'];
  /** What the proposal asked in. */
  currency: string;
  /** What the budget it was measured against is held in. */
  processCurrency: string;
}) => {
  const t = useTranslations();

  return (
    <span className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      <Badge variant="warning">
        <LuStepForward
          aria-hidden
          data-icon="inline-start"
          className="text-warning rtl:-scale-x-100"
        />
        {t('decisions.review.skippedBadge')}
      </Badge>
      {t('decisions.review.skippedReason', {
        cost: formatCountAmount({
          amount: cost,
          unit,
          currency,
        }),
        available: formatCountAmount({
          amount: budgetAvailable,
          unit,
          currency: processCurrency,
        }),
      })}
    </span>
  );
};

/**
 * A count figure in the unit the count was taken in, which may be points or
 * hours rather than money. A count stored without its unit was in money.
 */
function formatCountAmount({
  amount,
  unit,
  currency,
}: {
  amount: number;
  unit: SelectionCountRow['unit'];
  currency: string;
}): string {
  return unit
    ? formatBallotAmount({ amount, unit })
    : formatCurrency(amount, undefined, currency);
}

const CardHeading = ({
  title,
  href,
  submitterName,
}: {
  title: string;
  href: string | undefined;
  submitterName: string | null | undefined;
}) => (
  <div className="flex flex-col gap-1">
    {href ? (
      <Link href={href} className="text-base text-foreground hover:underline">
        <bdi>{title}</bdi>
      </Link>
    ) : (
      <span className="text-base">
        <bdi>{title}</bdi>
      </span>
    )}
    {submitterName ? (
      <span className="text-sm text-muted-foreground">
        <bdi>{submitterName}</bdi>
      </span>
    ) : null}
  </div>
);

const CountStats = ({
  count,
  currency,
  isMuted,
}: {
  count: NonNullable<SelectableRowProps['count']>;
  currency: SelectableRowProps['currency'];
  isMuted: boolean;
}) => {
  const t = useTranslations();
  return (
    <>
      <span>
        <span className="sr-only">{t('decisions.review.placeLabel')} </span>
        <PlaceBadge place={count.position} isMuted={isMuted} />
      </span>
      {count.rankPoints !== null ? (
        <span className="text-base">
          {t('decisions.review.pointsCount', { count: count.rankPoints })}
        </span>
      ) : null}
      <span className="text-sm text-muted-foreground">
        {t('decisions.review.votersCount', { count: count.voteCount })}
      </span>
      <span className="text-sm text-muted-foreground">
        {t('decisions.review.rankedFirstCount', {
          count: count.firstRankCount,
        })}
      </span>
      {count.cost !== undefined ? (
        <span className="text-base">
          {formatCountAmount({
            amount: count.cost,
            unit: count.unit,
            currency,
          })}
        </span>
      ) : null}
    </>
  );
};
