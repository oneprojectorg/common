import type { VoteAggregation } from './types';

type VoteSummary = Pick<
  VoteAggregation,
  | 'voteCount'
  | 'approvalCount'
  | 'rejectionCount'
  | 'abstainCount'
  | 'approvalRate'
  | 'rankCounts'
  | 'rankedVoteCount'
>;

export function summarizeVotes(
  votes: Array<{ voteData: unknown; rank: number | null }>,
): VoteSummary {
  let approvalCount = 0;
  let rejectionCount = 0;
  let abstainCount = 0;
  const rankCounts: { [rank: number]: number } = {};
  let rankedVoteCount = 0;

  for (const vote of votes) {
    if (vote.rank != null) {
      rankCounts[vote.rank] = (rankCounts[vote.rank] ?? 0) + 1;
      rankedVoteCount++;
    }

    const voteData = vote.voteData as Record<string, unknown> | null;
    if (voteData?.approved === true || voteData?.vote === 'approve') {
      approvalCount++;
    } else if (voteData?.approved === false || voteData?.vote === 'reject') {
      rejectionCount++;
    } else if (voteData?.vote === 'abstain') {
      abstainCount++;
    }
  }

  const voteCount = votes.length;

  return {
    voteCount,
    approvalCount,
    rejectionCount,
    abstainCount,
    approvalRate: voteCount > 0 ? approvalCount / voteCount : 0,
    rankCounts,
    rankedVoteCount,
  };
}
