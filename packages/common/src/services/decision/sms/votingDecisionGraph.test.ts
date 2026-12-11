import { TestDecisionsDataManager } from '@op/common/testing';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  type DecisionGraph,
  decisionGraphArbitrary,
} from '../../../../testing/arbitraries/decisionGraph';
import { materializeDecisionGraph } from '../../../../testing/helpers/materializeDecisionGraph';
import { type SmsBallotPage, listSmsBallotPage } from './smsBallotBrowse';

// Each run seeds whole decisions, so it costs far more than a unit property.
const DATABASE_RUNS = 10;

describe('materializeDecisionGraph', () => {
  it('stores every generated decision and proposal as the SMS ballot reads it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    await fc.assert(
      fc.asyncProperty(
        decisionGraphArbitrary({
          pool: {
            decision: { minLength: 1, maxLength: 2 },
            proposal: { maxLength: 7 },
          },
        }),
        (graph) => expectBallotsMatch({ graph, testData }),
      ),
      { numRuns: DATABASE_RUNS },
    );
  }, 120_000);

  it('keeps every proposal of a decision with more than ten', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    await fc.assert(
      fc.asyncProperty(
        decisionGraphArbitrary({
          pool: {
            decision: { minLength: 1, maxLength: 1 },
            proposal: { minLength: 11, maxLength: 11 },
          },
        }).map(onlyFirstDecision),
        (graph) => expectBallotsMatch({ graph, testData }),
      ),
      // Shrinking reseeds eleven proposals per step, so report the first failure.
      { numRuns: 1, endOnFailure: true },
    );
  }, 120_000);
});

const expectBallotsMatch = async ({
  graph,
  testData,
}: {
  graph: DecisionGraph;
  testData: TestDecisionsDataManager;
}) => {
  const { decisions, codeOf } = await materializeDecisionGraph({
    graph,
    testData,
  });

  expect(decisions).toHaveLength(graph.decision.length);
  for (const { entity, key, proposals } of decisions) {
    const pages = await readAllPages(key);
    const expected = proposals
      .map(({ entity: proposal }) => ({
        code: codeOf(proposal),
        title: proposal.title,
      }))
      .sort((a, b) => a.code - b.code);

    for (const page of pages) {
      expect(page.decisionName).toBe(entity.name);
      expect(page.total).toBe(proposals.length);
    }
    expect(
      pages.flatMap((page) =>
        page.items.map(({ code, title }) => ({ code, title })),
      ),
    ).toEqual(expected);
  }
};

// The generator can give a proposal a decision of its own, so this points
// every proposal at the first decision.
const onlyFirstDecision = (graph: DecisionGraph): DecisionGraph => {
  const [first] = graph.decision;
  if (!first) {
    return graph;
  }
  return {
    decision: [first],
    proposal: graph.proposal.map((entry) => ({ ...entry, decision: first })),
  };
};

const readAllPages = async (key: {
  authUserId: string;
  instanceId: string;
}) => {
  const pages: SmsBallotPage[] = [];
  let after: number | undefined;
  do {
    const page = await listSmsBallotPage({ ...key, after });
    pages.push(page);
    after = page.nextCursor ?? undefined;
  } while (after !== undefined);
  return pages;
};
