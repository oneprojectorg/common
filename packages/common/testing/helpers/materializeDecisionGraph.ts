import type {
  DecisionEntity,
  DecisionGraph,
  ProposalEntity,
} from '../arbitraries/decisionGraph';
import type { TestDecisionsDataManager } from './TestDecisionsDataManager';
import { seedVotingDecision } from './smsVotingDecision';

export const materializeDecisionGraph = async ({
  graph,
  testData,
}: {
  graph: DecisionGraph;
  testData: TestDecisionsDataManager;
}) => {
  const proposalsByDecision = new Map<DecisionEntity, ProposalEntity[]>(
    graph.decision.map((decision) => [decision, []]),
  );
  for (const proposal of graph.proposal) {
    proposalsByDecision.get(proposal.decision)?.push(proposal);
  }

  const decisions = [];
  const codes = new Map<ProposalEntity, number>();
  for (const [decision, proposals] of proposalsByDecision) {
    const seeded = await seedVotingDecision({
      testData,
      name: decision.name,
      voting: decision.voting,
      proposals,
    });
    const materialized = proposals.map((proposal, index) => {
      const row = seeded.proposals[index];
      if (!row) {
        throw new Error(`Proposal "${proposal.title}" was not seeded`);
      }
      codes.set(proposal, row.code);
      return { entity: proposal, id: row.id, code: row.code };
    });
    decisions.push({
      entity: decision,
      key: seeded.key,
      user: seeded.user,
      proposals: materialized,
    });
  }

  return {
    decisions,
    codeOf: (proposal: ProposalEntity) => {
      const code = codes.get(proposal);
      if (code === undefined) {
        throw new Error(`Proposal "${proposal.title}" is not in this graph`);
      }
      return code;
    },
  };
};
