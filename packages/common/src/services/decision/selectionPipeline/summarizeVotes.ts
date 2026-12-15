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

    const approved = readKey(vote.voteData, 'approved');
    const choice = readKey(vote.voteData, 'vote');
    if (approved === true || choice === 'approve') {
      approvalCount++;
    } else if (approved === false || choice === 'reject') {
      rejectionCount++;
    } else if (choice === 'abstain') {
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

function readKey(voteData: unknown, key: 'approved' | 'vote'): unknown {
  return voteData !== null && typeof voteData === 'object' && key in voteData
    ? Object.getOwnPropertyDescriptor(voteData, key)?.value
    : undefined;
}
