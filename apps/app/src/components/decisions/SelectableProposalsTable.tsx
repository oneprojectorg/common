'use client';

import { formatCurrency } from '@/utils/formatting';
import type {
  MoneyAmount,
  Proposal,
  SelectionCountRow,
} from '@op/common/client';
import { useMediaQuery } from '@op/hooks';
import { Badge } from '@op/sense/Badge';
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
import { screens } from '@op/styles/constants';
import { type ReactNode, memo, useState } from 'react';
import {
  LuChevronDown,
  LuChevronUp,
  LuInfo,
  LuStepForward,
} from 'react-icons/lu';

import { Link, useTranslations } from '@/lib/i18n';

import { getBudgetCurrency } from './BudgetDisplay';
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
  /** Undefined for a proposal the count never walked. */
  count: SelectionCountRow | undefined;
  /** The count passed it over for cost and took a later proposal. */
  isSkipped: boolean;
  currency: string;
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
  showVotes = false,
  count,
  isCountOrder = false,
  showBudget: showBudgetColumn = true,
  canEditProposals = true,
  awards,
}: SelectableProposalsTableProps) => {
  const t = useTranslations();
  const isMobile = useMediaQuery(`(max-width: ${screens.md})`);
  const selectedSet = new Set(selectedIds);
  const showCount = (count?.size ?? 0) > 0;
  const showBudget = showBudgetColumn && !awards && !showCount;
  const [isBelowLineShown, setIsBelowLineShown] = useState(false);
  // The place of the last proposal the count selected.
  const budgetLine = Math.max(
    0,
    ...[...(count?.values() ?? [])]
      .filter((row) => row.isSelected)
      .map((row) => row.position),
  );
  const isBelowLine = (proposal: Proposal) =>
    (count?.get(proposal.id)?.position ?? Infinity) > budgetLine;
  const drawsBudgetLine = showCount && isCountOrder && budgetLine > 0;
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
        size="sm"
        aria-expanded={isBelowLineShown}
        onClick={() => setIsBelowLineShown((shown) => !shown)}
      >
        {t(
          isBelowLineShown
            ? 'decisions.review.hideBelowBudgetLine'
            : 'decisions.review.showBelowBudgetLine',
          { count: foldable.length },
        )}
        {isBelowLineShown ? (
          <LuChevronUp aria-hidden />
        ) : (
          <LuChevronDown aria-hidden />
        )}
      </Button>
    ) : null;
  const shownBelowLine = isBelowLineShown
    ? belowLine
    : belowLine.filter((proposal) => selectedSet.has(proposal.id));

  const rowProps = (proposal: Proposal): SelectableRowProps => ({
    proposal,
    isSelected: selectedSet.has(proposal.id),
    href: getProposalHref?.(proposal),
    showVotes: showVotes && !showCount,
    showCount,
    count: count?.get(proposal.id),
    isSkipped:
      count?.get(proposal.id)?.isSelected === false && !isBelowLine(proposal),
    currency: awards?.getCurrency(proposal.id) ?? getBudgetCurrency(undefined),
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

  if (isMobile) {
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
        {budgetLineToggle ? (
          <li className="flex justify-center border-t pt-3">
            {budgetLineToggle}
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
            <TableHead>{t('decisions.budgetLabel')}</TableHead>
          ) : null}
          {showCount ? (
            <>
              <TableHead className="text-end">
                {t('decisions.review.pointsLabel')}
                <ColumnHint column={t('decisions.review.pointsLabel')}>
                  {t('decisions.review.pointsHint')}
                </ColumnHint>
              </TableHead>
              <TableHead className="text-end">
                {t('decisions.review.votersLabel')}
                <ColumnHint column={t('decisions.review.votersLabel')}>
                  {t('decisions.review.votersHint')}
                </ColumnHint>
              </TableHead>
              <TableHead className="text-end">
                {t('decisions.review.rankedFirstLabel')}
                <ColumnHint column={t('decisions.review.rankedFirstLabel')}>
                  {t('decisions.review.rankedFirstHint')}
                </ColumnHint>
              </TableHead>
              <TableHead className="text-end">
                {t('decisions.review.costLabel')}
              </TableHead>
            </>
          ) : (
            <TableHead>{t('decisions.categoryLabel')}</TableHead>
          )}
          {showVotes && !showCount ? (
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
        {budgetLineToggle ? (
          <TableRow className="border-t-2 hover:bg-transparent">
            {/* Wider than any column set, so it always spans the table. */}
            <TableCell colSpan={9} className="text-center">
              {budgetLineToggle}
            </TableCell>
          </TableRow>
        ) : null}
        {shownBelowLine.map((proposal) => (
          <SelectableProposalRow key={proposal.id} {...rowProps(proposal)} />
        ))}
      </TableBody>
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
    count,
    isSkipped,
    currency,
    showBudget,
    canEditProposals,
    onToggle,
  } = props;
  const t = useTranslations();
  const award = rowAward(props);
  const fields = resolvePresentationFields({
    proposal,
    defaultTitle: t('decisions.proposals.untitledProposal'),
  });

  return (
    <TableRow className="group">
      {showCount ? (
        <TableCell className="text-muted-foreground tabular-nums">
          {count?.position ?? '—'}
        </TableCell>
      ) : null}
      <TableCell>
        <div className="flex flex-col">
          {href ? (
            <Link
              href={href}
              className={cn(
                'text-base hover:underline',
                isSkipped ? 'text-muted-foreground' : 'text-foreground',
              )}
            >
              <bdi>{fields.title}</bdi>
            </Link>
          ) : (
            <span
              className={cn('text-base', isSkipped && 'text-muted-foreground')}
            >
              <bdi>{fields.title}</bdi>
            </span>
          )}
          {fields.submitterName ? (
            <span className="text-sm text-muted-foreground">
              {fields.submitterName}
            </span>
          ) : null}
          {isSkipped && count ? (
            <SkippedNote count={count} currency={currency} />
          ) : null}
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
          <CountCell>{count?.rankPoints}</CountCell>
          <CountCell>{count?.voteCount}</CountCell>
          <CountCell>{count?.firstRankCount}</CountCell>
          <CountCell>
            {count ? formatCurrency(count.cost, undefined, currency) : null}
          </CountCell>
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
    isSkipped,
    currency,
    showBudget,
    onToggle,
  } = props;
  const t = useTranslations();
  const award = rowAward(props);
  const fields = resolvePresentationFields({
    proposal,
    defaultTitle: t('decisions.proposals.untitledProposal'),
  });

  return (
    <SelectionCard isSelected={isSelected}>
      <div className="flex flex-col gap-1">
        {href ? (
          <Link
            href={href}
            className="text-base text-foreground hover:underline"
          >
            <bdi>{fields.title}</bdi>
          </Link>
        ) : (
          <span className="text-base">
            <bdi>{fields.title}</bdi>
          </span>
        )}
        {fields.submitterName ? (
          <span className="text-sm text-muted-foreground">
            {fields.submitterName}
          </span>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {showBudget && fields.budget ? (
          <span className="text-base">{fields.budget}</span>
        ) : null}
        {showCount ? null : (
          <SelectionCategoryChips labels={fields.categories} />
        )}
        {count ? (
          <>
            <span className="text-sm text-muted-foreground tabular-nums">
              {t('decisions.review.placeBadge', { place: count.position })}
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
            <span className="text-base">
              {formatCurrency(count.cost, undefined, currency)}
            </span>
          </>
        ) : null}
        {showVotes ? (
          <span className="text-sm text-muted-foreground">
            {t('decisions.review.votesCount', {
              count: proposal.voteCount ?? 0,
            })}
          </span>
        ) : null}
      </div>
      {isSkipped && count ? (
        <SkippedNote count={count} currency={currency} />
      ) : null}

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

/** A count figure; a dash for a proposal the count never walked. */
const CountCell = ({ children }: { children: ReactNode }) => (
  <TableCell className="text-end tabular-nums">
    {children ?? <span className="text-sm text-muted-foreground">—</span>}
  </TableCell>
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
            className="ms-1 align-middle text-muted-foreground"
          >
            <LuInfo aria-hidden />
          </Button>
        }
      />
      <TooltipContent className="text-start whitespace-normal">
        {children}
      </TooltipContent>
    </Tooltip>
  );
}

const SkippedNote = ({
  count,
  currency,
}: {
  count: SelectionCountRow;
  currency: string;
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
        cost: formatCurrency(count.cost, undefined, currency),
        available: formatCurrency(count.budgetAvailable, undefined, currency),
      })}
    </span>
  );
};
