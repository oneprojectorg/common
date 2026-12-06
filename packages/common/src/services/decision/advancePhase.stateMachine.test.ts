import {
  TestDecisionsDataManager,
  schemaWithThreePhases,
} from '@op/common/testing';
import { db } from '@op/db/client';
import { ProcessStatus } from '@op/db/schema';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { ConflictError, ValidationError } from '../../utils';
import { revertPhase } from './revertPhase';

const PHASE_IDS = schemaWithThreePhases.phases.map((phase) => phase.id);
const LAST_INDEX = PHASE_IDS.length - 1;

const phaseIdAt = (index: number) => {
  const phaseId = PHASE_IDS[index];
  if (!phaseId) {
    throw new Error(`No phase at index ${index}`);
  }
  return phaseId;
};

/** What the test believes: the position of the current phase. */
interface Model {
  currentIndex: number;
}

/** The system under test: a published instance in the test database. */
interface Real {
  instanceId: string;
  testData: TestDecisionsDataManager;
}

type PhaseCommand = fc.AsyncCommand<Model, Real>;

/**
 * The database must agree with the model after every command: the instance is
 * on the modelled phase, and its transition history is an unbroken chain from
 * the first phase to the current one — one row per advance not yet reverted.
 */
async function expectDatabaseToMatch(model: Model, real: Real) {
  const instance = await db.query.processInstances.findFirst({
    where: { id: real.instanceId },
    columns: { currentStateId: true },
  });
  expect(instance?.currentStateId).toBe(phaseIdAt(model.currentIndex));

  const history = await db.query.stateTransitionHistory.findMany({
    where: { processInstanceId: real.instanceId },
    orderBy: { transitionedAt: 'asc' },
    columns: { fromStateId: true, toStateId: true },
  });
  expect(history).toEqual(
    PHASE_IDS.slice(0, model.currentIndex).map((fromStateId, index) => ({
      fromStateId,
      toStateId: phaseIdAt(index + 1),
    })),
  );
}

class AdvanceCommand implements PhaseCommand {
  check = (model: Readonly<Model>) => model.currentIndex < LAST_INDEX;

  async run(model: Model, real: Real) {
    const result = await real.testData.advancePhase({
      instanceId: real.instanceId,
      fromPhaseId: phaseIdAt(model.currentIndex),
      toPhaseId: phaseIdAt(model.currentIndex + 1),
    });

    expect(result.conflict).toBe(false);
    model.currentIndex += 1;
    await expectDatabaseToMatch(model, real);
  }

  toString = () => 'advance';
}

/** An advance from a phase the instance is not on, as a stale screen or a late cron would send. */
class StaleAdvanceCommand implements PhaseCommand {
  constructor(readonly staleIndex: number) {}

  check = (model: Readonly<Model>) => this.staleIndex !== model.currentIndex;

  async run(model: Model, real: Real) {
    const result = await real.testData.advancePhase({
      instanceId: real.instanceId,
      fromPhaseId: phaseIdAt(this.staleIndex),
      toPhaseId: phaseIdAt(this.staleIndex + 1),
    });

    expect(result).toEqual({
      conflict: true,
      currentStateId: phaseIdAt(model.currentIndex),
    });
    await expectDatabaseToMatch(model, real);
  }

  toString = () => `advance from stale phase ${phaseIdAt(this.staleIndex)}`;
}

class RevertCommand implements PhaseCommand {
  check = (model: Readonly<Model>) => model.currentIndex > 0;

  async run(model: Model, real: Real) {
    const result = await revertPhase({
      instanceId: real.instanceId,
      fromPhaseId: phaseIdAt(model.currentIndex),
    });

    expect(result).toEqual({
      currentPhaseId: phaseIdAt(model.currentIndex - 1),
      revertedPhaseId: phaseIdAt(model.currentIndex),
    });
    model.currentIndex -= 1;
    await expectDatabaseToMatch(model, real);
  }

  toString = () => 'revert';
}

/** A revert from a phase the instance is not on. */
class StaleRevertCommand implements PhaseCommand {
  constructor(readonly staleIndex: number) {}

  check = (model: Readonly<Model>) => this.staleIndex !== model.currentIndex;

  async run(model: Model, real: Real) {
    await expect(
      revertPhase({
        instanceId: real.instanceId,
        fromPhaseId: phaseIdAt(this.staleIndex),
      }),
    ).rejects.toThrow(ConflictError);
    await expectDatabaseToMatch(model, real);
  }

  toString = () => `revert from stale phase ${phaseIdAt(this.staleIndex)}`;
}

/** A revert while on the first phase: every advance has already been undone. */
class RevertWithNothingToUndoCommand implements PhaseCommand {
  check = (model: Readonly<Model>) => model.currentIndex === 0;

  async run(model: Model, real: Real) {
    await expect(revertPhase({ instanceId: real.instanceId })).rejects.toThrow(
      ValidationError,
    );
    await expectDatabaseToMatch(model, real);
  }

  toString = () => 'revert with nothing to undo';
}

const commandsArb = fc.commands(
  [
    fc.constant(new AdvanceCommand()),
    fc.constant(new RevertCommand()),
    fc.constant(new RevertWithNothingToUndoCommand()),
    fc
      .nat({ max: LAST_INDEX - 1 })
      .map((staleIndex) => new StaleAdvanceCommand(staleIndex)),
    fc
      .nat({ max: LAST_INDEX })
      .map((staleIndex) => new StaleRevertCommand(staleIndex)),
  ],
  { maxCommands: 12 },
);

describe('advancePhase and revertPhase', () => {
  // Each run seeds its own published instance, so keep the run count low.
  it('keep the instance on the modelled phase through any sequence of advances, reverts and stale requests', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    await fc.assert(
      fc.asyncProperty(commandsArb, async (commands) => {
        const setup = await testData.createDecisionSetup({
          processSchema: schemaWithThreePhases,
          instanceCount: 1,
          grantAccess: true,
          status: ProcessStatus.PUBLISHED,
        });
        const real: Real = {
          instanceId: setup.instance.instance.id,
          testData,
        };
        const model: Model = { currentIndex: 0 };
        await expectDatabaseToMatch(model, real);

        await fc.asyncModelRun(() => ({ model, real }), commands);
      }),
      { numRuns: 15 },
    );
  }, 300_000);
});
