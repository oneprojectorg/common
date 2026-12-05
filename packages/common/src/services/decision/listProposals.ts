import { and, db, sql } from '@op/db/client';
import {
  ProposalStatus,
  decisionsVoteProposals,
  decisionsVoteSubmissions,
  proposals,
} from '@op/db/schema';
import { logger } from '@op/logging';
import { checkPermission, permission } from 'access-zones';
import { type SQL, count as countFn } from 'drizzle-orm';

import {
  DEFAULT_MONEY_CURRENCY,
  type MoneyAmount,
  isValidCurrencyCode,
} from '../../money';
import {
  PAGE_LIMIT,
  decodeCursor,
  encodeCursor,
  getCursorCondition,
} from '../../utils';
import type { AccessUser } from '../access';
import { getActivelyFlaggedItemIds } from '../moderation/moderationVisibility';
import { getProcessMembershipIndex } from './getProcessMembershipIndex';
import type { ProposalAdvanceTarget } from './getProposalAdvanceTarget';
import { getProposalDocumentsContent } from './getProposalDocumentsContent';
import { getProposalRelationshipData } from './getProposalRelationshipData';
import { getSelectedProposalIds } from './getSelectedProposalIds';
import { ballotRankPosition } from './getVoterBallot';
import type { InstanceWithPhases } from './instancePhases';
import { isDevelopWindowOpen } from './isDevelopWindowOpen';
import { resolvePhaseAdvancement } from './proposalAdvancement';
import {
  encodeProposalAuthor,
  proposalAuthorRelation,
  proposalProfileColumns,
} from './proposalAuthor';
import { parseProposalData } from './proposalDataSchema';
import { buildProposalListPreview } from './proposalListPreview';
import { resolveProposalListScope } from './resolveProposalListScope';
import { resolveProposalTemplates } from './resolveProposalTemplate';
import { isPostSubmissionEditingAllowed } from './utils/phaseSettings';

export interface ListProposalsInput {
  processInstanceId: string;
  submittedByProfileId?: string;
  status?: ProposalStatus;
  search?: string;
  categoryId?: string;
  /** Scope results to a specific phase. Defaults to the current phase when omitted. */
  phaseId?: string;
  /**
   * The "Not advanced" filter: rejected proposals plus, on the current phase,
   * those earlier phases left behind. Without it, the phase's other proposals.
   */
  notAdvanced?: boolean;
  /**
   * Restrict results to proposals voted on by this profile. Bypasses phase
   * resolution so a ballot remains accessible after the process advances past
   * the voting phase.
   */
  votedByProfileId?: string;
  /**
   * Restrict results to proposals liked by this profile. Likes are private: a
   * caller can only request their own.
   */
  likedByProfileId?: string;
  /**
   * Internal override: skip phase resolution and use this exact set of IDs.
   * Not exposed on the tRPC schema — public callers should use phaseId or
   * votedByProfileId.
   */
  proposalIds?: string[];
  phase?: 'results';
  limit?: number;
  // Keyset pagination cursor from a previous page's `next` (see `getCursorCondition`).
  cursor?: string | null;
  orderBy?: 'createdAt' | 'updatedAt' | 'status' | 'votes';
  dir?: 'asc' | 'desc';
  skipAccessCheck?: boolean; // For trusted contexts like background jobs
  /**
   * When true, each returned proposal carries a `voteCount` aggregated from
   * vote submissions on `processInstanceId`. Pair with `orderBy: 'votes'` to
   * have the database drive the sort (descending count, createdAt tiebreak).
   * When used with `votedByProfileId`, counts are only returned after results
   * are formally published (gate prevents live-tally exposure during voting).
   */
  includeVoteCounts?: boolean;
  includeBudgetTotal?: boolean;
  /**
   * Internal override: also return the full `documentContent` fragments per
   * row. Not exposed on the tRPC schema — list reads ship the precomputed
   * `previewText` instead; only trusted full-content consumers (e.g. the
   * proposals export) should set this.
   */
  includeDocumentContent?: boolean;
}

export const listProposals = async ({
  input,
  user,
}: {
  input: ListProposalsInput;
  // Only the auth-user id is ever read from the caller (see
  // `resolveProposalListScope`), so this takes the narrow `AccessUser` rather
  // than a full Supabase `User`. Trusted server-side callers — the proposals
  // export workflow — hold an auth id but no session object, and widening here
  // lets them pass it without fabricating a `User`.
  user: AccessUser | undefined;
}) => {
  const { processInstanceId, skipAccessCheck = false } = input;

  // Access/phase/visibility/moderation scope is resolved by the shared helper
  // so this paginated read and `listProposalLocations` filter identically.
  const {
    instance,
    currentProfileId,
    canManageProposals,
    profileRoles,
    isEmpty,
    buildWhereClause,
    buildIsOutsideCurrentPhase,
    rankedBallotIds,
  } = await resolveProposalListScope({ input, user });

  const advanceTargetPromise = getListAdvanceTarget({
    instance,
    includesNotAdvanced:
      canManageProposals && buildIsOutsideCurrentPhase !== undefined,
  });
  advanceTargetPromise.catch(() => {});

  // The empty short-circuit is split around the cursor decode to preserve
  // pre-existing error semantics: trusted contexts always exited before
  // decoding, while authenticated callers decoded first — so a malformed
  // cursor still throws for them even when the result set is empty.
  const emptyResult = {
    items: [],
    total: 0,
    budgetTotal: null,
    canManageProposals,
    next: null,
  };

  if (isEmpty && skipAccessCheck) {
    return emptyResult;
  }

  const { orderBy = 'createdAt', dir = 'desc' } = input;
  // A ranked ballot comes back whole, in rank order: its ids are already in
  // hand, so one page holds every row and no cursor is needed.
  const limit = rankedBallotIds?.length ?? input.limit ?? PAGE_LIMIT.md;
  const decodedCursor = input.cursor
    ? decodeCursor<{ value: string | Date; id: string }>(input.cursor)
    : undefined;

  if (isEmpty) {
    return emptyResult;
  }

  const { includeVoteCounts = false } = input;

  // Voter-filtered queries (votedByProfileId) always return a voteCount field,
  // but the count is gated on a successful results record so live tallies are
  // never exposed during voting: null until results are published, after which
  // 0 always means zero recorded votes.
  let resultsPublished = false;
  if (input.votedByProfileId) {
    const publishedResult = await db.query.decisionProcessResults.findFirst({
      where: {
        processInstanceId,
        success: true,
      },
      columns: { id: true },
    });
    resultsPublished = !!publishedResult;
  }

  const effectiveIncludeVoteCounts = input.votedByProfileId
    ? resultsPublished
    : includeVoteCounts;

  // Vote-count correlated subquery factory. Called by both the `extras`
  // callback and the `orderBy` callback so each receives the v2-aliased
  // `table` and embeds the correct outer-column reference.
  //
  // Scoping the join to `processInstanceId` ensures cross-instance ballots
  // can't inflate counts.
  const voteCountExpr = (t: typeof proposals) =>
    sql<number>`(
      SELECT COUNT(*)::int FROM ${decisionsVoteSubmissions}
      INNER JOIN ${decisionsVoteProposals}
        ON ${decisionsVoteProposals.voteSubmissionId} = ${decisionsVoteSubmissions.id}
      WHERE ${decisionsVoteProposals.proposalId} = ${t.id}
      AND ${decisionsVoteSubmissions.processInstanceId} = ${input.processInstanceId}
    )`;

  const [rawProposalList, totals] = await Promise.all([
    db.query.proposals.findMany({
      // Cursor lives only on the data query so `total` stays the full count.
      // `votes` sorts by a computed aggregate, so it can't keyset (never paginated).
      where: {
        RAW: (table) =>
          and(
            buildWhereClause(table),
            orderBy === 'votes' || rankedBallotIds
              ? undefined
              : getCursorCondition({
                  column: table[orderBy] ?? table.createdAt,
                  tieBreakerColumn: table.id,
                  cursor: decodedCursor,
                  direction: dir,
                }),
          )!,
      },
      with: {
        submittedBy: proposalAuthorRelation,
        profile: { columns: proposalProfileColumns },
      },
      // Fetch one extra to detect whether a next page exists.
      limit: limit + 1,
      extras: {
        ...(effectiveIncludeVoteCounts && {
          voteCount: (table, { sql: sqlOp }) =>
            sqlOp<number>`${voteCountExpr(table)}`.as('vote_count'),
        }),
        ...(buildIsOutsideCurrentPhase && {
          isOutsideCurrentPhase: (table, { sql: sqlOp }) =>
            sqlOp<boolean>`${buildIsOutsideCurrentPhase(table)}`.as(
              'is_outside_current_phase',
            ),
        }),
      },
      orderBy: (table, { asc: ascOp, desc: descOp }) => {
        // `id` tie-break: without it, rows sharing the primary sort key
        // return in undefined order and flipping `dir` has no visible effect.
        const directional = dir === 'asc' ? ascOp : descOp;
        if (rankedBallotIds) {
          return [
            ascOp(
              ballotRankPosition({
                rankedProposalIds: rankedBallotIds,
                proposalId: table.id,
              }),
            ),
            ascOp(table.id),
          ];
        }
        if (orderBy === 'votes') {
          return [
            descOp(voteCountExpr(table)),
            descOp(table.createdAt),
            descOp(table.id),
          ];
        }
        return [
          directional(table[orderBy] ?? table.createdAt),
          directional(table.id),
        ];
      },
    }),
    // Count uses the same builder against the schema table, producing
    // unaliased SQL that matches the FROM clause here.
    getListTotals({
      where: buildWhereClause(proposals),
      processInstanceId,
      includeBudgetTotal: input.includeBudgetTotal === true,
    }),
  ]);

  const hasMore = rawProposalList.length > limit;
  const proposalList = hasMore
    ? rawProposalList.slice(0, limit)
    : rawProposalList;

  type ProposalListItem = (typeof proposalList)[number];

  const [templateFor, advanceTarget] = await Promise.all([
    resolveProposalTemplates({
      proposals: proposalList,
      instance,
    }),
    advanceTargetPromise,
  ]);

  const profileIds = proposalList
    .map((proposal) => proposal.profileId)
    .filter((id): id is string => Boolean(id));

  const [
    relationshipData,
    authorMemberships,
    documentContentMap,
    selectedIds,
    flaggedIds,
  ] = await Promise.all([
    getProposalRelationshipData({ profileIds, currentProfileId }),
    getProcessMembershipIndex({
      instanceProfileId: instance.profileId,
      authors: proposalList.map((proposal) =>
        Array.isArray(proposal.submittedBy)
          ? proposal.submittedBy[0]
          : proposal.submittedBy,
      ),
    }),
    getProposalDocumentsContent(
      proposalList.map((proposal) => {
        const parsed = parseProposalData(proposal.proposalData);
        return {
          id: proposal.id,
          proposalData: proposal.proposalData,
          proposalTemplate: templateFor(proposal.id),
          collaborationDocVersionId:
            proposal.status === ProposalStatus.DRAFT
              ? undefined
              : parsed.collaborationDocVersionId,
        };
      }),
      // A single unavailable document must not break the whole list.
      { onFetchError: 'omit' },
    ),
    getSelectedProposalIds(processInstanceId),
    // Flagged items reach this point only for their creator or an admin —
    // decorate them so the UI can render the "Flagged" indicator.
    getActivelyFlaggedItemIds(
      'proposal',
      proposalList.map((proposal) => proposal.id),
    ),
  ]);

  const hasAdminPermission = checkPermission(
    { profile: permission.ADMIN },
    profileRoles,
  );

  const submittedEditingAllowed =
    isPostSubmissionEditingAllowed({
      phases: instance.phases,
      currentPhaseId: instance.currentStateId,
    }) || (await isDevelopWindowOpen({ instance }));

  const proposalsWithCounts = proposalList.map((proposal: ProposalListItem) => {
    const rawSubmittedBy = Array.isArray(proposal.submittedBy)
      ? proposal.submittedBy[0]
      : proposal.submittedBy;
    const submittedBy = rawSubmittedBy
      ? encodeProposalAuthor(rawSubmittedBy, authorMemberships)
      : rawSubmittedBy;
    const profile = Array.isArray(proposal.profile)
      ? proposal.profile[0]
      : proposal.profile;
    const relationshipInfo = relationshipData.get(proposal.profileId);

    const isEditable =
      input.phase !== 'results' &&
      (hasAdminPermission ||
        (proposal.submittedByProfileId === currentProfileId &&
          (proposal.status === ProposalStatus.DRAFT ||
            submittedEditingAllowed)));

    // List rows ship a precomputed plain-text preview plus fragment-resolved
    // system fields instead of the full document fragments; the fragments
    // themselves only ride along for trusted full-content consumers.
    const proposalTemplate = templateFor(proposal.id);
    const documentContent = documentContentMap.get(proposal.id);
    const parsedProposalData = parseProposalData(proposal.proposalData);
    const { previewText, systemFieldOverrides } = buildProposalListPreview({
      documentContent,
      proposalTemplate,
      existingBudget: parsedProposalData.budget,
    });

    // `voteCount` only rides along as an extra when the count was requested.
    const voteCount = effectiveIncludeVoteCounts
      ? Number('voteCount' in proposal ? (proposal.voteCount ?? 0) : 0)
      : null;

    return {
      id: proposal.id,
      processInstanceId: proposal.processInstanceId,
      formSchemaId: proposal.formSchemaId,
      proposalData: {
        ...parsedProposalData,
        ...systemFieldOverrides,
      },
      status: proposal.status,
      shortCode: proposal.shortCode,
      visibility: proposal.visibility,
      createdAt: proposal.createdAt,
      updatedAt: proposal.updatedAt,
      profileId: proposal.profileId,
      submittedBy,
      profile,
      likesCount: relationshipInfo?.likesCount || 0,
      followersCount: relationshipInfo?.followersCount || 0,
      isLikedByUser: relationshipInfo?.isLikedByUser || false,
      isFollowedByUser: relationshipInfo?.isFollowedByUser || false,
      commentsCount: relationshipInfo?.commentsCount || 0,
      isEditable,
      isSelected: selectedIds.has(proposal.id),
      isFlagged: flaggedIds.has(proposal.id),
      previewText: previewText ?? undefined,
      documentContent: input.includeDocumentContent
        ? documentContent
        : undefined,
      proposalTemplate,
      ...getAdvancementFields({ proposal, advanceTarget }),
      // Ballot reads always carry the field: `null` until results are
      // published (so no live tally leaks), a real count afterwards — where
      // `0` unambiguously means zero recorded votes.
      ...(input.votedByProfileId
        ? { voteCount }
        : effectiveIncludeVoteCounts && { voteCount }),
    };
  });

  // Keyset cursor off the last row's sort value + id tiebreak (votes can't
  // keyset, so it stays a single page).
  const lastItem = proposalsWithCounts[proposalsWithCounts.length - 1];
  const cursorValue =
    lastItem && orderBy !== 'votes' ? lastItem[orderBy] : null;
  // `!= null` (not a truthy check) so a falsy-but-valid sort value — e.g. a
  // rubric score of 0 — still produces a cursor instead of silently ending.
  const next =
    hasMore && lastItem && cursorValue != null
      ? encodeCursor<{ value: string | Date; id: string }>({
          value: cursorValue,
          id: lastItem.id,
        })
      : null;

  return {
    items: proposalsWithCounts,
    total: totals.total,
    budgetTotal: totals.budgetTotal,
    canManageProposals,
    next,
  };
};

async function getListTotals({
  where,
  processInstanceId,
  includeBudgetTotal,
}: {
  where: SQL;
  processInstanceId: string;
  includeBudgetTotal: boolean;
}): Promise<{ total: number; budgetTotal: MoneyAmount | null }> {
  if (!includeBudgetTotal) {
    const [row] = await db
      .select({ count: countFn() })
      .from(proposals)
      .where(where);
    return { total: Number(row?.count ?? 0), budgetTotal: null };
  }

  const { amount, currency } = getStoredBudgetColumns();
  const [row] = await db
    .select({
      count: countFn(),
      amount: sql<string | null>`sum(${amount})`,
      minCurrency: sql<string | null>`min(${currency})`,
      maxCurrency: sql<string | null>`max(${currency})`,
    })
    .from(proposals)
    .where(where);

  const total = Number(row?.count ?? 0);
  if (!row || row.amount == null || row.minCurrency == null) {
    return { total, budgetTotal: null };
  }
  if (row.minCurrency !== row.maxCurrency) {
    logger.warn('Proposal budgets cannot be summed', {
      processInstanceId,
      reason: 'mixed-currencies',
    });
    return { total, budgetTotal: null };
  }
  if (!isValidCurrencyCode(row.minCurrency)) {
    logger.warn('Proposal budgets cannot be summed', {
      processInstanceId,
      reason: 'invalid-currency',
    });
    return { total, budgetTotal: null };
  }
  return {
    total,
    budgetTotal: { amount: Number(row.amount), currency: row.minCurrency },
  };
}

// Casts run only after `jsonb_typeof` or the pattern accepts the value, so stored data cannot fail the list.
function getStoredBudgetColumns(): { amount: SQL; currency: SQL } {
  const budget = sql`${proposals.proposalData}->'budget'`;
  const isCanonical = sql`jsonb_typeof(${budget}->'amount') = 'number' AND jsonb_typeof(${budget}->'currency') = 'string'`;
  const isLegacy = sql`(jsonb_typeof(${budget}) = 'number' OR (jsonb_typeof(${budget}) = 'string' AND btrim(${budget} #>> '{}') ~ '^-?[0-9]+([.][0-9]+)?$'))`;

  return {
    amount: sql`CASE WHEN ${isCanonical} THEN (${budget}->>'amount')::numeric WHEN ${isLegacy} THEN btrim(${budget} #>> '{}')::numeric END`,
    currency: sql`CASE WHEN ${isCanonical} THEN upper(btrim(${budget}->>'currency')) WHEN ${isLegacy} THEN ${DEFAULT_MONEY_CURRENCY}::text END`,
  };
}

/**
 * Where a left-behind row can advance to. The rules past the row's own status
 * are the same for every row, so this is checked once per page.
 */
async function getListAdvanceTarget({
  instance,
  includesNotAdvanced,
}: {
  instance: InstanceWithPhases<
    Parameters<typeof resolvePhaseAdvancement>[0]['instance']
  >;
  includesNotAdvanced: boolean;
}): Promise<ProposalAdvanceTarget | undefined> {
  if (!includesNotAdvanced) {
    return undefined;
  }
  const advancement = await resolvePhaseAdvancement({ dbClient: db, instance });
  if (!advancement.ok) {
    return undefined;
  }
  const { phaseId, name } = advancement.currentPhase;
  return { phaseId, phaseName: name ?? phaseId };
}

/**
 * `isOutsideCurrentPhase` is only an extra when the list includes what didn't
 * advance; a rejected row stays listed but can't advance.
 */
function getAdvancementFields({
  proposal,
  advanceTarget,
}: {
  proposal: { status: string | null; isOutsideCurrentPhase?: unknown };
  advanceTarget: ProposalAdvanceTarget | undefined;
}) {
  if (!('isOutsideCurrentPhase' in proposal)) {
    return {};
  }
  const isOutsideCurrentPhase = Boolean(proposal.isOutsideCurrentPhase);
  return {
    isOutsideCurrentPhase,
    advanceTarget:
      isOutsideCurrentPhase && proposal.status !== ProposalStatus.REJECTED
        ? advanceTarget
        : undefined,
  };
}
