import { and, asc, db, desc, eq, gt, lt, or, sql } from '@op/db/client';
import {
  decisionProcessResultSelections,
  decisionProcessResults,
  decisionsVoteProposals,
  decisionsVoteSubmissions,
  processInstances,
} from '@op/db/schema';
import { permission } from 'access-zones';

import {
  PAGE_LIMIT,
  NotFoundError,
  type Paginated,
  decodeCursor,
  encodeCursor,
} from '../../utils';
import { type AccessUser, assertInstanceProfileAccess } from '../access';
import { listProposals } from './listProposals';

type SelectionCursor = { voteCount: number; id: string };

type ResultProposalItem = Awaited<
  ReturnType<typeof listProposals>
>['items'][number] & {
  selectionRank: number | null;
  voteCount: number;
  allocated: string | null;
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
}): Promise<Paginated<ResultProposalItem> | null> => {
  const instance = await db
    .select({
      id: processInstances.id,
      profileId: processInstances.profileId,
      ownerProfileId: processInstances.ownerProfileId,
    })
    .from(processInstances)
    .where(eq(processInstances.id, processInstanceId))
    .limit(1);

  if (!instance[0]) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  await assertInstanceProfileAccess({
    user,
    instance: instance[0],
    profilePermissions: { decisions: permission.READ },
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

  // Scoped to this instance so ballots from another instance can't inflate it.
  const voteCounts = db
    .select({
      proposalId: decisionsVoteProposals.proposalId,
      count: sql<number>`count(*)::int`.as('vote_count'),
    })
    .from(decisionsVoteProposals)
    .innerJoin(
      decisionsVoteSubmissions,
      eq(decisionsVoteProposals.voteSubmissionId, decisionsVoteSubmissions.id),
    )
    .where(eq(decisionsVoteSubmissions.processInstanceId, processInstanceId))
    .groupBy(decisionsVoteProposals.proposalId)
    .as('vote_counts');
  const voteCount = sql<number>`coalesce(${voteCounts.count}, 0)`;

  const cursorData = cursor ? decodeCursor<SelectionCursor>(cursor) : null;
  const cursorCondition = cursorData
    ? or(
        lt(voteCount, cursorData.voteCount),
        and(
          eq(voteCount, cursorData.voteCount),
          gt(decisionProcessResultSelections.id, cursorData.id),
        ),
      )
    : undefined;

  const paginatedSelections = await db
    .select({
      id: decisionProcessResultSelections.id,
      proposalId: decisionProcessResultSelections.proposalId,
      selectionRank: decisionProcessResultSelections.selectionRank,
      allocated: decisionProcessResultSelections.allocated,
      voteCount,
    })
    .from(decisionProcessResultSelections)
    .leftJoin(
      voteCounts,
      eq(voteCounts.proposalId, decisionProcessResultSelections.proposalId),
    )
    .where(
      and(
        eq(decisionProcessResultSelections.processResultId, result.id),
        cursorCondition,
      ),
    )
    .orderBy(desc(voteCount), asc(decisionProcessResultSelections.id))
    .limit(limit + 1); // Fetch one extra to check hasMore

  if (paginatedSelections.length === 0) {
    return {
      items: [],
      next: null,
    };
  }

  // Check if we have more items
  const hasMore = paginatedSelections.length > limit;
  const selections = hasMore
    ? paginatedSelections.slice(0, limit)
    : paginatedSelections;
  const paginatedProposalIds = selections.map((s) => s.proposalId);

  const { items: enrichedProposals } = await listProposals({
    input: {
      processInstanceId,
      proposalIds: paginatedProposalIds,
      limit: paginatedProposalIds.length,
    },
    user,
  });

  const proposalMap = new Map(enrichedProposals.map((p) => [p.id, p]));

  const proposalsWithRankAndVotes = selections
    .map((selection) => {
      const proposal = proposalMap.get(selection.proposalId);

      // Proposal must exist since we queried for these specific IDs
      if (!proposal) {
        return null;
      }

      return {
        ...proposal,
        selectionRank: selection.selectionRank,
        voteCount: selection.voteCount,
        allocated: selection.allocated,
      };
    })
    .filter((p) => p !== null);

  // Encode cursor from the last item
  const lastItem = selections[selections.length - 1];
  const nextCursor =
    hasMore && lastItem
      ? encodeCursor<SelectionCursor>({
          voteCount: lastItem.voteCount,
          id: lastItem.id,
        })
      : null;

  return {
    items: proposalsWithRankAndVotes,
    next: nextCursor,
  };
};
