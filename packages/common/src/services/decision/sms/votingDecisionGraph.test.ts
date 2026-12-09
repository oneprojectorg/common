import { TestDecisionsDataManager } from '@op/common/testing';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { decisionGraphArbitrary } from '../../../../testing/arbitraries/decisionGraph';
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
        async (graph) => {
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
        },
      ),
      { numRuns: DATABASE_RUNS },
    );
  }, 120_000);
});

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
