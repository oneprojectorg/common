import { proposals } from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import { countProposalsByCategory } from './countProposalsByCategory';
import { getListTotals } from './getListTotals';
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
}): Promise<{
  counts: ProposalFilterCounts;
  /** The liker the Liked count was taken for. */
  currentProfileId: string | undefined;
}> => {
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
  const countScope = async (scopeInput: ProposalFilterCountsInput) =>
    countInScope(
      await resolveProposalListScope({ input: scopeInput, user }),
      input.processInstanceId,
    );

  const allScope = resolveProposalListScope({ input: withoutStatus, user });

  const [all, notAdvanced, liked, categories] = await Promise.all([
    allScope.then((scope) => countInScope(scope, input.processInstanceId)),
    countScope({ ...withoutStatus, notAdvanced: true }),
    allScope.then(({ currentProfileId }) =>
      currentProfileId
        ? countScope({ ...withoutStatus, likedByProfileId: currentProfileId })
        : null,
    ),
    resolveProposalListScope({ input: withoutCategory, user }).then(
      countByCategory,
    ),
  ]);

  const { currentProfileId } = await allScope;

  return {
    counts: { statuses: { all, notAdvanced, liked }, categories },
    currentProfileId,
  };
};

type ProposalListScope = Awaited<ReturnType<typeof resolveProposalListScope>>;

const countInScope = async (
  { isEmpty, buildWhereClause }: ProposalListScope,
  processInstanceId: string,
): Promise<number> => {
  if (isEmpty) {
    return 0;
  }
  const { total } = await getListTotals({
    where: buildWhereClause(proposals),
    processInstanceId,
    includeBudgetTotal: false,
  });
  return total;
};

const countByCategory = async ({
  isEmpty,
  buildWhereClause,
}: ProposalListScope): Promise<ProposalFilterCounts['categories']> => {
  if (isEmpty) {
    return [];
  }
  const counts = await countProposalsByCategory(buildWhereClause(proposals));
  return Array.from(counts, ([categoryId, count]) => ({ categoryId, count }));
};
