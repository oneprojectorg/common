'use client';

import { useCanLinkToProfile } from '@/hooks/useCanLinkToProfile';
import { useProposalEngagement } from '@/hooks/useProposalEngagement';
import { getPublicUrl } from '@/utils';
import { getAvatarImageProps } from '@/utils/getAvatarImageProps';
import { ProposalStatus, Visibility } from '@op/api/encoders';
import {
  type Proposal,
  type ProposalTranslation,
  normalizeProposalCategories,
} from '@op/common/client';
import { match } from '@op/core';
import { Badge, BadgeNumber } from '@op/sense/Badge';
import { Header3 } from '@op/sense/Header';
import { ProposalCard as SenseProposalCard } from '@op/sense/ProposalCard';
import { StatusBadge } from '@op/sense/StatusBadge';
import { cn } from '@op/sense/lib/utils';
import type { ComponentProps, ReactNode } from 'react';
import { LuCircleX } from 'react-icons/lu';

import { Link, useTranslations } from '@/lib/i18n';

import { useAuthorName } from '@/components/decisions/useAuthorName';

import { formatBudget } from '../BudgetDisplay';
import { TranslateLink } from '../TranslateLink';
import {
  getProposalContentPreview,
  resolveProposalSystemFields,
} from '../proposalContentUtils';
import { useProposalReviewDecoration } from '../proposalReviewDecoration';
import { useCommentsAllowed } from '../useCommentsAllowed';
import { useProposalCardTranslation } from './useProposalCardTranslation';

/**
 * Maps the app's `Proposal` into the presentational values the sense
 * `ProposalCard` composite expects (title / budget / category tags / authors /
 * preview), applying any per-card translation. Shared by every proposal-card
 * surface so the mapping lives in one place.
 */
export function useProposalCardData({
  proposal,
  cardTranslation,
}: {
  proposal: Proposal;
  cardTranslation?: ProposalTranslation;
}) {
  const t = useTranslations();
  const formatAuthorName = useAuthorName();
  const canLinkToProfile = useCanLinkToProfile();
  const { title, budget, category } = resolveProposalSystemFields(proposal);

  const titleText =
    cardTranslation?.title ??
    (title ||
      proposal.profile.name ||
      t('decisions.proposals.untitledProposal'));

  const budgetText = formatBudget(budget) ?? undefined;

  const displayCategories = cardTranslation?.category
    ? cardTranslation.category
    : normalizeProposalCategories(category);

  // Link the author to their profile only when linking is allowed and the
  // author isn't anonymous.
  const authorHref =
    proposal.submittedBy &&
    canLinkToProfile &&
    !proposal.submittedBy.isAnonymous
      ? `/profile/${proposal.submittedBy.slug}`
      : undefined;
  const avatar = getAvatarImageProps(
    getPublicUrl(proposal.submittedBy?.avatarImage?.name),
  );
  const authors = proposal.submittedBy
    ? [
        {
          name:
            formatAuthorName(proposal.submittedBy) ||
            proposal.submittedBy.slug ||
            '',
          avatarSrc: avatar.src,
          avatarSrcSet: avatar.srcSet,
          href: authorHref,
        },
      ]
    : undefined;

  const translatedPreview = cardTranslation?.preview;
  const previewText =
    translatedPreview === undefined
      ? (proposal.previewText ??
        getProposalContentPreview(
          proposal.documentContent,
          proposal.formSchema ?? undefined,
        ))
      : undefined;
  const description = (translatedPreview ?? previewText) || undefined;

  return { titleText, budgetText, displayCategories, authors, description };
}

/** The state that says who can see this proposal at all, if any. */
const restrictionOf = ({ status, visibility, isFlagged }: Proposal) => {
  // DRAFT wins over HIDDEN: a draft created in a hidden-by-default phase
  // should still read as "Draft" to its author, not "Hidden".
  if (status === ProposalStatus.DRAFT) {
    return 'draft';
  }

  // A flagged proposal is hidden from members pending a moderation verdict.
  if (isFlagged) {
    return 'flagged';
  }

  return visibility === Visibility.HIDDEN ? 'hidden' : undefined;
};

interface ProposalBadgeProps {
  proposal: Proposal;
  className?: string;
}

/** Restricted visibility on its own, for surfaces the candidacy states don't fit. */
export const ProposalRestrictionBadge = ({
  proposal,
  className,
}: ProposalBadgeProps) => {
  const t = useTranslations();

  return match(restrictionOf(proposal), {
    draft: (
      <StatusBadge variant="inactive" className={className}>
        {t('decisions.draftStatus')}
      </StatusBadge>
    ),
    flagged: (
      <StatusBadge variant="alert" className={className}>
        {t('posts.flaggedBadge')}
      </StatusBadge>
    ),
    hidden: (
      <StatusBadge variant="warning" className={className}>
        {t('decisions.proposals.hiddenStatus')}
      </StatusBadge>
    ),
    _: null,
  });
};

/** Proposal status/visibility surfaced as the composite's `headerBadge`. */
export const ProposalStatusBadge = ({
  proposal,
  className,
}: ProposalBadgeProps) => {
  const t = useTranslations();
  const { status, isSelected } = proposal;

  // Restricted visibility outranks the candidacy states below it.
  if (restrictionOf(proposal)) {
    return (
      <ProposalRestrictionBadge proposal={proposal} className={className} />
    );
  }

  // "Selected" is driven by results selection, not the editable `status`.
  if (isSelected) {
    return (
      <StatusBadge variant="success" className={className}>
        {t('decisions.proposals.selectedStatus')}
      </StatusBadge>
    );
  }

  if (isNotAdvanced(proposal)) {
    return (
      <StatusBadge variant="alert" icon={LuCircleX} className={className}>
        {t('decisions.proposals.notAdvancedStatus')}
      </StatusBadge>
    );
  }

  return match(status, {
    [ProposalStatus.APPROVED]: (
      <StatusBadge variant="success" className={className}>
        {t('decisions.proposals.shortlistedStatus')}
      </StatusBadge>
    ),
    _: null,
  });
};

export interface ProposalCardViewProps extends Omit<
  ComponentProps<'div'>,
  'title' | 'children'
> {
  proposal: Proposal;
  /** Detail link — when set the title becomes the card's stretched primary link. */
  href?: string;
  /** Forwarded to the sense `ProposalCard` prop of the same name. */
  onTitleClick?: ComponentProps<'a'>['onClick'];
  /** Forwarded to the sense `ProposalCard` prop of the same name. */
  titleHitArea?: ComponentProps<typeof SenseProposalCard>['titleHitArea'];
  /** Utility-corner slot (menu / select toggle). */
  aside?: ReactNode;
  /** Action row (Revise / Edit / Delete). */
  actions?: ReactNode;
  /** Show the engagement counts (likes / follows / comments). */
  showMetrics?: boolean;
  /** Shows the preview of what the proposal says; omit to show it, false to leave it out. */
  showDescription?: boolean;
  /**
   * Makes the like and follow counts pressable. The counts are the controls —
   * there is no separate Like/Follow pair repeating the same two icons. Ignored
   * for viewers who can't act (anonymous, or no engagement access), who get the
   * plain numbers.
   */
  canEngage?: boolean;
  /** Render the "Revision requested" badge instead of the status badge. */
  revisionRequested?: boolean;
  /**
   * Badge above the title. Defaults to `ProposalStatusBadge`; pass `null` for
   * no badge, or another one where the default's states don't fit.
   */
  headerBadge?: ReactNode;
  /** Selected treatment (teal border + title) for vote/selection phases. */
  selected?: boolean;
  /** Off where the whole card is a control (active voting): a button can't nest in it. */
  showTranslateLink?: boolean;
  /** Running vote total; renders the "N Total Votes" row when set. */
  totalVotes?: number;
  /** Awarded badge for funded proposals — shown on the right of the votes row. */
  awardedLabel?: ReactNode;
  /** Left of the status row — typically a `StatusBadge`. */
  status?: ReactNode;
  /**
   * Right of the status row (e.g. a "3 Reviewed" count). Left unset, a review
   * surface's decoration provider fills it (see `useProposalReviewDecoration`).
   */
  reviewedLabel?: ReactNode;
}

/**
 * The standard decisions proposal card: maps a `Proposal` onto the sense
 * `ProposalCard` composite. Used by the grid, results, ballot, and map list
 * surfaces — each passes the slots (`aside`, `actions`) and flags it needs.
 * Extra `div` props (onClick / role / aria-*) pass through to the card root so
 * callers can make the whole card an interactive vote target.
 */
export const ProposalCardView = ({
  proposal,
  href,
  onTitleClick,
  titleHitArea,
  aside,
  actions,
  showMetrics = false,
  showDescription = true,
  canEngage = false,
  revisionRequested = false,
  // A default parameter, so `null` reaches the card as "no badge" while an
  // absent prop still gets the standard one.
  headerBadge = <ProposalStatusBadge proposal={proposal} />,
  selected,
  showTranslateLink = true,
  totalVotes,
  awardedLabel,
  status,
  reviewedLabel,
  className,
  ...rest
}: ProposalCardViewProps) => {
  const t = useTranslations();
  const translation = useProposalCardTranslation({
    proposal,
    enabled: showTranslateLink,
  });
  const { titleText, budgetText, displayCategories, authors, description } =
    useProposalCardData({
      proposal,
      cardTranslation: translation.translation,
    });
  // Empty unless a review surface provides it; an explicit slot always wins.
  const decoration = useProposalReviewDecoration(proposal.id);

  const tags =
    revisionRequested || displayCategories.length === 0
      ? undefined
      : displayCategories;

  const metrics = useProposalCardMetrics({ proposal, showMetrics, canEngage });

  const badge = revisionRequested ? (
    <StatusBadge variant="revision">
      {t('decisions.review.revisionRequestedLabel')}
    </StatusBadge>
  ) : (
    headerBadge
  );
  const header = (
    <>
      <TranslateLink translation={translation} />
      {badge}
    </>
  );

  return (
    <SenseProposalCard
      title={titleText}
      href={href}
      onTitleClick={onTitleClick}
      titleHitArea={titleHitArea}
      linkComponent={Link}
      className={className}
      selected={selected}
      headerBadge={header}
      aside={aside}
      budget={budgetText}
      tags={tags}
      authors={authors}
      description={showDescription ? description : undefined}
      metrics={metrics}
      totalVotes={totalVotes}
      totalVotesLabel={t('decisions.proposals.totalVotesLabel')}
      awardedLabel={awardedLabel}
      status={status}
      reviewedLabel={reviewedLabel ?? decoration.reviewedLabel}
      actions={actions}
      data-testid="proposal-card"
      {...rest}
    />
  );
};

/**
 * The engagement counts (likes / follows / comments) for the card, or
 * `undefined` when the surface doesn't show them.
 */
function useProposalCardMetrics({
  proposal,
  showMetrics,
  canEngage,
}: {
  proposal: Proposal;
  showMetrics: boolean;
  canEngage: boolean;
}) {
  const t = useTranslations();
  const engagement = useProposalEngagement({ proposal, canEngage });
  const commentsEnabled = useCommentsAllowed(proposal.processInstanceId);

  if (!showMetrics) {
    return undefined;
  }

  // Labels are passed rather than left to the card's English defaults: they're
  // the metrics' accessible names.
  return {
    likes: {
      count: proposal.likesCount || 0,
      label: t('decisions.proposals.likesLabel'),
      ...(engagement && {
        active: engagement.isLiked,
        onClick: engagement.onLike,
      }),
    },
    bookmarks: {
      count: proposal.followersCount || 0,
      label: t('Followers'),
      // No `onFollow` for an author — the count stays, the press goes.
      ...(engagement?.onFollow && {
        active: engagement.isFollowed,
        onClick: engagement.onFollow,
      }),
    },
    ...(commentsEnabled && {
      comments: {
        count: proposal.commentsCount || 0,
        label: t('decisions.proposals.commentsHeading'),
      },
    }),
  };
}

/**
 * Compact proposal card for confirm modals: the title, then the author, budget
 * and category tags in one row. Numbered when the ballot is ranked.
 */
export const ProposalMiniCard = ({
  proposal,
  rank,
  className,
}: {
  proposal: Proposal;
  /** 1-based position on a ranked ballot. */
  rank?: number;
  className?: string;
}) => {
  const { titleText, budgetText, displayCategories, authors } =
    useProposalCardData({ proposal });
  const author = authors?.[0];

  return (
    <div className={cn('flex gap-4 rounded-lg border bg-muted p-6', className)}>
      {rank !== undefined && (
        // Centred on the title's first line.
        <BadgeNumber aria-hidden className="mt-1">
          {rank}
        </BadgeNumber>
      )}
      <div className="flex min-w-0 flex-col gap-3">
        <Header3>{titleText}</Header3>
        <div className="flex flex-wrap items-center gap-2">
          {author && (
            <span className="text-sm text-muted-foreground">
              <bdi>{author.name}</bdi>
            </span>
          )}
          {budgetText && (
            <Badge variant="outline" className="bg-background">
              {budgetText}
            </Badge>
          )}
          {displayCategories.map((category) => (
            <Badge key={category} variant="secondary">
              <bdi>{category}</bdi>
            </Badge>
          ))}
        </div>
      </div>
    </div>
  );
};

/** Rejected, or left behind by an earlier transition whatever its status. */
const isNotAdvanced = ({
  status,
  isOutsideCurrentPhase,
}: Pick<Proposal, 'status' | 'isOutsideCurrentPhase'>) =>
  isOutsideCurrentPhase === true || status === ProposalStatus.REJECTED;
