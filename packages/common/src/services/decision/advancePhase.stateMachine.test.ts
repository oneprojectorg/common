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

/**
 * Every command from every phase it is allowed on, in an order that walks the
 * instance forward to the last phase and back. Generated sequences reach most
 * of these pairs on a given run but not reliably all of them.
 */
const EVERY_COMMAND_FROM_EVERY_PHASE: readonly PhaseCommand[] = [
  // On submission
  new RevertWithNothingToUndoCommand(),
  new StaleAdvanceCommand(1),
  new StaleRevertCommand(1),
  new StaleRevertCommand(2),
  new AdvanceCommand(),
  // On review
  new StaleAdvanceCommand(0),
  new StaleRevertCommand(0),
  new StaleRevertCommand(2),
  new AdvanceCommand(),
  // On final
  new StaleAdvanceCommand(0),
  new StaleAdvanceCommand(1),
  new StaleRevertCommand(0),
  new StaleRevertCommand(1),
  new RevertCommand(),
  // Back on review
  new RevertCommand(),
];

async function seedPublishedInstance(
  testData: TestDecisionsDataManager,
): Promise<Real> {
  const setup = await testData.createDecisionSetup({
    processSchema: schemaWithThreePhases,
    instanceCount: 1,
    grantAccess: true,
    status: ProcessStatus.PUBLISHED,
  });
  return { instanceId: setup.instance.instance.id, testData };
}

/** Undoes every advance, so one seeded instance can serve many runs. */
async function revertToFirstPhase(real: Real) {
  const instance = await db.query.processInstances.findFirst({
    where: { id: real.instanceId },
    columns: { currentStateId: true },
  });
  const advances = PHASE_IDS.findIndex(
    (phaseId) => phaseId === instance?.currentStateId,
  );
  if (advances === -1) {
    throw new Error(`Instance is on an unknown phase`);
  }
  for (let undone = 0; undone < advances; undone += 1) {
    await revertPhase({ instanceId: real.instanceId });
  }
}

describe('advancePhase and revertPhase', () => {
  it('handle every command from every phase it is allowed on', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const real = await seedPublishedInstance(testData);
    const model: Model = { currentIndex: 0 };
    await expectDatabaseToMatch(model, real);

    for (const command of EVERY_COMMAND_FROM_EVERY_PHASE) {
      // A command that is not allowed here means the walk itself is wrong.
      expect(command.check(model)).toBe(true);
      await command.run(model, real);
    }
  });

  it('keep the instance on the modelled phase through any sequence of advances, reverts and stale requests', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const real = await seedPublishedInstance(testData);

    await fc.assert(
      fc.asyncProperty(commandsArb, async (commands) => {
        // Reset from the database, not the model: a failed run or a shrink
        // attempt leaves the instance wherever it stopped.
        await revertToFirstPhase(real);
        const model: Model = { currentIndex: 0 };
        await expectDatabaseToMatch(model, real);

        await fc.asyncModelRun(() => ({ model, real }), commands);
      }),
      { numRuns: 100 },
    );
  }, 300_000);
});
