import { type DbClient, db as defaultDb, eq } from '@op/db/client';
import { proposalCategories } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { CommonError, NotFoundError } from '../../utils';
import { assertProfileAccess } from '../assert';
import { getInboundSelection } from './getInboundSelection';
import { getProposalIdsForPhase } from './getProposalsForPhase';
import { getPhases } from './instancePhases';
import { isLegacyInstanceData } from './isLegacyInstance';
import { listProposals } from './listProposals';
import type { Proposal } from './schemas/proposal';
import type {
  SelectionCountRow,
  SelectionSortOrder,
} from './schemas/selectionCount';

export interface SelectionCandidates {
  items: Proposal[];
  /** Size of the whole eligible pool, before `categoryId` narrows it. */
  totalCandidates: number;
  /**
   * Pool proposals the inbound selection pipeline chose while the transition
   * awaits approval. Like `totalCandidates`, not narrowed by `categoryId`.
   */
  pipelinePickIds: string[];
  /**
   * The held pipeline's count for every pool proposal its budget walked, in
   * its order: the picks, the ones it skipped and the ones the budget never
   * reached. Empty without such a pipeline.
   */
  selectionCount: SelectionCountRow[];
  /** The order `items` came back in: the one asked for, or the default. */
  sortOrder: SelectionSortOrder;
}

interface ListSelectionCandidatesInput {
  processInstanceId: string;
  user: User;
  /** Filter via the canonical `proposalCategories` join, not `proposalData.category`. */
  categoryId?: string;
  /**
   * `funding` follows the held pipeline's count, and is `votes` when there
   * is no count to follow. Left out, it is `funding` when there is a count
   * and `votes`, highest-voted first, when there is not.
   */
  sortOrder?: SelectionSortOrder;
  db?: DbClient;
}

/**
 * Admin-gated. Lists proposals eligible to be manually selected into the current
 * phase — i.e. the proposals that belong to the previous phase's membership.
 * Returns an empty list when there is no previous phase (initial or legacy).
 */
export async function listSelectionCandidates({
  processInstanceId,
  user,
  categoryId,
  sortOrder,
  db = defaultDb,
}: ListSelectionCandidatesInput): Promise<SelectionCandidates> {
  const instance = await db.query.processInstances.findFirst({
    where: { id: processInstanceId },
  });

  if (!instance) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  if (!instance.profileId) {
    throw new CommonError(
      'Decision instance does not have an associated profile',
    );
  }

  await assertProfileAccess({
    user,
    profileId: instance.profileId,
    permissions: { decisions: permission.ADMIN },
  });

  const previousPhaseId = await resolvePreviousPhaseId({ instance, db });
  if (!previousPhaseId) {
    return {
      items: [],
      totalCandidates: 0,
      pipelinePickIds: [],
      selectionCount: [],
      sortOrder: resolveSortOrder({ sortOrder, hasCount: false }),
    };
  }

  // Resolved unconditionally: `totalCandidates` and `pipelinePickIds` describe
  // the unfiltered pool even when the filter matches nothing.
  const [phaseCandidateIds, categoryRows, inbound] = await Promise.all([
    getProposalIdsForPhase({ instance, phaseId: previousPhaseId, db }),
    categoryId
      ? db
          .select({ proposalId: proposalCategories.proposalId })
          .from(proposalCategories)
          .where(eq(proposalCategories.taxonomyTermId, categoryId))
      : undefined,
    getInboundSelection({
      processInstanceId,
      phaseId: instance.currentStateId,
      includeCount: true,
      db,
    }),
  ]);
  const totalCandidates = phaseCandidateIds.length;
  // Held only: once confirmed, the attachments are the admin's list.
  const held = inbound && !inbound.isConfirmed ? inbound : undefined;
  const pipelinePickIds = phaseCandidateIds.filter((id) =>
    held?.outcomes.has(id),
  );
  const poolIds = new Set(phaseCandidateIds);
  const selectionCount =
    held?.count?.rows.filter((row) => poolIds.has(row.proposalId)) ?? [];
  const sort = resolveSortOrder({
    sortOrder,
    hasCount: selectionCount.length > 0,
  });
  const pool = {
    totalCandidates,
    pipelinePickIds,
    selectionCount,
    sortOrder: sort,
  };

  if (categoryRows?.length === 0) {
    return { items: [], ...pool };
  }

  const categoryProposalIds = categoryRows
    ? new Set(categoryRows.map((r) => r.proposalId))
    : undefined;

  const candidateIds = categoryProposalIds
    ? phaseCandidateIds.filter((id) => categoryProposalIds.has(id))
    : phaseCandidateIds;

  if (candidateIds.length === 0) {
    return { items: [], ...pool };
  }

  // Single relational query: `listProposals` joins the vote-count subquery via
  // `includeVoteCounts` and lets the DB drive ordering when `orderBy: 'votes'`.
  const { items } = await listProposals({
    input: {
      processInstanceId,
      proposalIds: candidateIds,
      limit: candidateIds.length,
      orderBy: sort === 'votes' || sort === 'funding' ? 'votes' : 'createdAt',
      dir: sort === 'oldest' ? 'asc' : 'desc',
      includeVoteCounts: true,
    },
    user,
  });

  return {
    items: sort === 'funding' ? inCountOrder(items, selectionCount) : items,
    ...pool,
  };
}

/**
 * `funding` is the held count's order. Without a count there is none to
 * follow, so the list is in vote order and says so.
 */
function resolveSortOrder({
  sortOrder,
  hasCount,
}: {
  sortOrder: SelectionSortOrder | undefined;
  hasCount: boolean;
}): SelectionSortOrder {
  const defaultSort = hasCount ? 'funding' : 'votes';

  return sortOrder === 'funding' ? defaultSort : (sortOrder ?? defaultSort);
}

/**
 * The proposals the count walked in its order, then the rest as the database
 * ordered them. The count's order lives on the transition, not in a column
 * the proposal query can sort by, and the list is the whole pool.
 */
function inCountOrder(
  items: Proposal[],
  selectionCount: readonly SelectionCountRow[],
): Proposal[] {
  const byId = new Map(items.map((proposal) => [proposal.id, proposal]));
  const counted = selectionCount.flatMap((row) => {
    const proposal = byId.get(row.proposalId);
    return proposal ? [proposal] : [];
  });
  const countedIds = new Set(counted.map((proposal) => proposal.id));

  return [...counted, ...items.filter((p) => !countedIds.has(p.id))];
}

async function resolvePreviousPhaseId({
  instance,
  db,
}: {
  instance: {
    id: string;
    instanceData: unknown;
    currentStateId: string | null;
  };
  db: DbClient;
}): Promise<string | undefined> {
  if (isLegacyInstanceData(instance.instanceData)) {
    return undefined;
  }

  const currentStateId = instance.currentStateId;
  if (!currentStateId) {
    return undefined;
  }

  const phases = await getPhases({ instance, db });
  if (phases.length === 0) {
    return undefined;
  }

  const currentIndex = phases.findIndex((p) => p.phaseId === currentStateId);
  if (currentIndex <= 0) {
    return undefined;
  }

  return phases[currentIndex - 1]?.phaseId;
}
