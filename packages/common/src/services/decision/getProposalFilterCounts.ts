import { countDistinct, db, eq } from '@op/db/client';
import { proposalCategories, proposals } from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import type { ListProposalsInput } from './listProposals';
import { resolveProposalListScope } from './resolveProposalListScope';
import type { ProposalFilterCounts } from './schemas/proposal';

type ProposalFilterCountsInput = Omit<ListProposalsInput, 'cursor' | 'limit'>;

/**
 * Counts for the proposal filter sheet. Every count goes through
 * `resolveProposalListScope`, the same access, phase, visibility and
 * moderation filter `listProposals` applies, so a count never includes a
 * proposal the list would hide from the caller.
 */
export const getProposalFilterCounts = async ({
  input,
  user,
}: {
  input: ProposalFilterCountsInput;
  user: User | undefined;
}): Promise<ProposalFilterCounts> => {
  const withoutStatus: ProposalFilterCountsInput = {
    ...input,
    status: undefined,
    notAdvanced: undefined,
    likedByProfileId: undefined,
  };
  const withoutCategory: ProposalFilterCountsInput = {
    ...input,
    categoryId: undefined,
    categoryIds: undefined,
  };

  const allScope = await resolveProposalListScope({
    input: withoutStatus,
    user,
  });
  const { currentProfileId } = allScope;

  const [all, notAdvanced, liked, categories] = await Promise.all([
    countInScope(allScope),
    resolveProposalListScope({
      input: { ...withoutStatus, notAdvanced: true },
      user,
    }).then(countInScope),
    currentProfileId
      ? resolveProposalListScope({
          input: { ...withoutStatus, likedByProfileId: currentProfileId },
          user,
        }).then(countInScope)
      : null,
    resolveProposalListScope({ input: withoutCategory, user }).then(
      countByCategory,
    ),
  ]);

  return { statuses: { all, notAdvanced, liked }, categories };
};

type ProposalListScope = Awaited<ReturnType<typeof resolveProposalListScope>>;

const countInScope = async ({
  isEmpty,
  buildWhereClause,
}: ProposalListScope): Promise<number> => {
  if (isEmpty) {
    return 0;
  }
  const [row] = await db
    .select({ count: countDistinct(proposals.id) })
    .from(proposals)
    .where(buildWhereClause(proposals));
  return Number(row?.count ?? 0);
};

const countByCategory = async ({
  isEmpty,
  buildWhereClause,
}: ProposalListScope): Promise<ProposalFilterCounts['categories']> => {
  if (isEmpty) {
    return [];
  }
  const rows = await db
    .select({
      categoryId: proposalCategories.taxonomyTermId,
      count: countDistinct(proposals.id),
    })
    .from(proposals)
    .innerJoin(
      proposalCategories,
      eq(proposalCategories.proposalId, proposals.id),
    )
    .where(buildWhereClause(proposals))
    .groupBy(proposalCategories.taxonomyTermId)
    .orderBy(proposalCategories.taxonomyTermId);
  return rows.map((row) => ({
    categoryId: row.categoryId,
    count: Number(row.count),
  }));
};
