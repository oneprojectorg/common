import { and, asc, db, desc, eq, gt, inArray, isNull, or } from '@op/db/client';
import {
  decisionProcessResultSelections,
  decisionProcessResults,
  decisionsVoteProposals,
  decisionsVoteSubmissions,
  processInstances,
} from '@op/db/schema';
import { permission } from 'access-zones';
import { count as countFn } from 'drizzle-orm';

import {
  PAGE_LIMIT,
  NotFoundError,
  type Paginated,
  decodeCursor,
  encodeCursor,
} from '../../utils';
import type { AccessUser } from '../access';
import { assertDecisionViewAccess } from './assertDecisionViewAccess';
import { getInboundSelection } from './getInboundSelection';
import { listProposals } from './listProposals';

// Uses selectionRank with id as tiebreaker for stable ordering
type SelectionCursor = { selectionRank: number | null; id: string };

type ResultProposalItem = Awaited<
  ReturnType<typeof listProposals>
>['items'][number] & {
  selectionRank: number | null;
  voteCount: number;
  allocated: string | null;
  /** Ranked-choice points the selection pipeline stored; null without one. */
  rankPoints: number | null;
};

export const getLatestResultWithProposals = async ({
  processInstanceId,
  user,
  limit = PAGE_LIMIT.md,
  cursor,
}: {
  processInstanceId: string;
  user?: AccessUser;
  limit?: number;
  cursor?: string | null;
}): Promise<
  | (Paginated<ResultProposalItem> & {
      /**
       * The selections this viewer can see across every page: counted under
       * the filter that shapes `items`, so the two never disagree.
       */
      total: number;
      /**
       * True when every selection, on this page or not, has ranked-choice
       * points. An admin's own addition has none.
       */
      isCountedByPoints: boolean;
    })
  | null
> => {
  const instance = await db
    .select({
      id: processInstances.id,
      profileId: processInstances.profileId,
      ownerProfileId: processInstances.ownerProfileId,
      currentStateId: processInstances.currentStateId,
      status: processInstances.status,
      instanceData: processInstances.instanceData,
    })
    .from(processInstances)
    .where(eq(processInstances.id, processInstanceId))
    .limit(1);

  if (!instance[0]) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  await assertDecisionViewAccess({
    user,
    instance: instance[0],
    orgFallbackPermissions: { decisions: permission.READ },
  });

  // Get the latest result (without loading all selections). Failed and
  // reverted runs are kept as audit records but never describe the instance's
  // current results, so they resolve to "no results" rather than an error.
  const result = await db._query.decisionProcessResults.findFirst({
    where: and(
      eq(decisionProcessResults.processInstanceId, processInstanceId),
      eq(decisionProcessResults.success, true),
    ),
    orderBy: [desc(decisionProcessResults.executedAt)],
  });

  if (!result) {
    return null;
  }

  // Decode cursor to get the last selectionRank and id from previous page
  const cursorData = cursor ? decodeCursor<SelectionCursor>(cursor) : null;

  // Build cursor condition - fetch items after the cursor position
  // Uses (selectionRank, id) for stable ordering even when ranks are equal
  const cursorCondition = cursorData
    ? cursorData.selectionRank !== null
      ? or(
          gt(
            decisionProcessResultSelections.selectionRank,
            cursorData.selectionRank,
          ),
          and(
            eq(
              decisionProcessResultSelections.selectionRank,
              cursorData.selectionRank,
            ),
            gt(decisionProcessResultSelections.id, cursorData.id),
          ),
          // Unranked rows sort last, so every one of them is still ahead.
          isNull(decisionProcessResultSelections.selectionRank),
        )
      : // Past the ranked rows: only unranked ones are still ahead.
        and(
          isNull(decisionProcessResultSelections.selectionRank),
          gt(decisionProcessResultSelections.id, cursorData.id),
        )
    : undefined;

  // Fetch selections with cursor-based pagination
  // The cursor narrows the page only, so `total` stays the full count.
  const [paginatedSelections, selectedIds] = await Promise.all([
    db
      .select({
        id: decisionProcessResultSelections.id,
        proposalId: decisionProcessResultSelections.proposalId,
        selectionRank: decisionProcessResultSelections.selectionRank,
        allocated: decisionProcessResultSelections.allocated,
      })
      .from(decisionProcessResultSelections)
      .where(
        cursorCondition
          ? and(
              eq(decisionProcessResultSelections.processResultId, result.id),
              cursorCondition,
            )
          : eq(decisionProcessResultSelections.processResultId, result.id),
      )
      .orderBy(
        asc(decisionProcessResultSelections.selectionRank),
        asc(decisionProcessResultSelections.id),
      )
      .limit(limit + 1), // Fetch one extra to check hasMore
    db
      .select({ proposalId: decisionProcessResultSelections.proposalId })
      .from(decisionProcessResultSelections)
      .where(eq(decisionProcessResultSelections.processResultId, result.id)),
  ]);

  // A selection row outlives a proposal that is later deleted, hidden or
  // flagged, and `listProposals` drops those from the page. Its own count over
  // the whole selection applies the same filter for this viewer.
  const countVisibleSelections = async () => {
    const { total } = await listProposals({
      input: {
        processInstanceId,
        proposalIds: selectedIds.map(({ proposalId }) => proposalId),
        limit: 1,
      },
      user,
    });

    return total;
  };

  if (paginatedSelections.length === 0) {
    return {
      items: [],
      next: null,
      total: await countVisibleSelections(),
      isCountedByPoints: false,
    };
  }

  // Check if we have more items
  const hasMore = paginatedSelections.length > limit;
  const selections = hasMore
    ? paginatedSelections.slice(0, limit)
    : paginatedSelections;
  const paginatedProposalIds = selections.map((s) => s.proposalId);

  const [voteCounts, { items: enrichedProposals }, total, inboundSelection] =
    await Promise.all([
      db
        .select({
          proposalId: decisionsVoteProposals.proposalId,
          count: countFn(),
        })
        .from(decisionsVoteProposals)
        .innerJoin(
          decisionsVoteSubmissions,
          eq(
            decisionsVoteProposals.voteSubmissionId,
            decisionsVoteSubmissions.id,
          ),
        )
        .where(
          and(
            inArray(decisionsVoteProposals.proposalId, paginatedProposalIds),
            eq(decisionsVoteSubmissions.processInstanceId, processInstanceId),
          ),
        )
        .groupBy(decisionsVoteProposals.proposalId),
      listProposals({
        input: {
          processInstanceId,
          proposalIds: paginatedProposalIds,
          limit: paginatedProposalIds.length,
        },
        user,
      }),
      countVisibleSelections(),
      getInboundSelection({
        processInstanceId,
        phaseId: instance[0].currentStateId,
      }),
    ]);

  const voteCountMap = new Map(
    voteCounts.map((vc) => [vc.proposalId, Number(vc.count)]),
  );

  const selectionDataMap = new Map(
    selections.map((s) => [
      s.proposalId,
      {
        selectionRank: s.selectionRank,
        voteCount: voteCountMap.get(s.proposalId) ?? 0,
        allocated: s.allocated,
      },
    ]),
  );

  const proposalMap = new Map(enrichedProposals.map((p) => [p.id, p]));

  // Map proposals to match the DB-ordered selection rank
  // The order is maintained from selections which was sorted by selectionRank at DB level
  const proposalsWithRankAndVotes = selections
    .map((selection) => {
      const proposal = proposalMap.get(selection.proposalId);
      const selectionData = selectionDataMap.get(selection.proposalId);

      // Proposal must exist since we queried for these specific IDs
      if (!proposal) {
        return null;
      }

      return {
        ...proposal,
        selectionRank: selectionData?.selectionRank ?? null,
        voteCount: selectionData?.voteCount ?? 0,
        allocated: selectionData?.allocated ?? null,
        rankPoints:
          inboundSelection?.outcomes.get(selection.proposalId)?.rankPoints ??
          null,
      };
    })
    .filter((p) => p !== null);

  // Encode cursor from the last item
  const lastItem = selections[selections.length - 1];
  const nextCursor =
    hasMore && lastItem
      ? encodeCursor<SelectionCursor>({
          selectionRank: lastItem.selectionRank,
          id: lastItem.id,
        })
      : null;

  return {
    items: proposalsWithRankAndVotes,
    next: nextCursor,
    total,
    isCountedByPoints: selectedIds.every(
      ({ proposalId }) =>
        inboundSelection?.outcomes.get(proposalId)?.rankPoints != null,
    ),
  };
};
