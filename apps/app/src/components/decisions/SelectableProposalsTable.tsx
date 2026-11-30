'use client';

import type { MoneyAmount, Proposal } from '@op/common/client';
import { useMediaQuery } from '@op/hooks';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@op/sense/Table';
import { screens } from '@op/styles/constants';
import { memo } from 'react';

import { Link, useTranslations } from '@/lib/i18n';

import { AdvanceToggleButton } from './selection/AdvanceToggleButton';
import { AwardCell } from './selection/AwardCell';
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
  /** Ranked-choice points by proposal id; adds the column when any exist. */
  rankPoints?: Readonly<Record<string, number | null>>;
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
  /** Undefined hides the points; null is a proposal the count left out. */
  points: number | null | undefined;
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
  rankPoints,
  showBudget: showBudgetColumn = true,
  canEditProposals = true,
  awards,
}: SelectableProposalsTableProps) => {
  const t = useTranslations();
  const isMobile = useMediaQuery(`(max-width: ${screens.md})`);
  const selectedSet = new Set(selectedIds);
  const showBudget = showBudgetColumn && !awards;
  const showPoints = Object.values(rankPoints ?? {}).some(
    (points) => points !== null,
  );

  const rowProps = (proposal: Proposal): SelectableRowProps => ({
    proposal,
    isSelected: selectedSet.has(proposal.id),
    href: getProposalHref?.(proposal),
    showVotes,
    points: showPoints ? (rankPoints?.[proposal.id] ?? null) : undefined,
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
        {proposals.map((proposal) => (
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
          <TableHead>{t('decisions.proposals.proposalLabel')}</TableHead>
          {showBudget ? (
            <TableHead>{t('decisions.budgetLabel')}</TableHead>
          ) : null}
          <TableHead>{t('decisions.categoryLabel')}</TableHead>
          {showPoints ? (
            <TableHead>{t('decisions.review.pointsLabel')}</TableHead>
          ) : null}
          {showVotes ? (
            <TableHead>{t('decisions.review.votesLabel')}</TableHead>
          ) : null}
          {awards ? (
            <TableHead className="text-end">
              {t('decisions.review.awardLabel')}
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
        {proposals.map((proposal) => (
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
    points,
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
      <TableCell>
        <div className="flex flex-col">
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
      <TableCell>
        <SelectionCategoryChips labels={fields.categories} />
      </TableCell>
      {points !== undefined ? (
        <TableCell>
          {points !== null ? (
            <span className="text-base">{points}</span>
          ) : (
            <span className="text-sm text-muted-foreground">—</span>
          )}
        </TableCell>
      ) : null}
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
    points,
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
        <SelectionCategoryChips labels={fields.categories} />
        {points != null ? (
          <span className="text-base">
            {t('decisions.review.pointsCount', { count: points })}
          </span>
        ) : null}
        {showVotes ? (
          <span className="text-sm text-muted-foreground">
            {t('decisions.review.votesCount', {
              count: proposal.voteCount ?? 0,
            })}
          </span>
        ) : null}
      </div>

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
