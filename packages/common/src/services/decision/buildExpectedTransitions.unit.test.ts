import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { CommonError, ValidationError } from '../../utils';
import { buildExpectedTransitions } from './buildExpectedTransitions';
import type { PhaseInstanceData } from './schemas/instanceData';
import { MAX_PHASES_PER_DECISION } from './utils/phaseOrder';

const INSTANCE_ID = 'instance-under-test';

const endDateArb = fc
  .date({
    min: new Date('2000-01-01T00:00:00.000Z'),
    max: new Date('2100-01-01T00:00:00.000Z'),
    noInvalidDate: true,
  })
  .map((date) => date.toISOString());

/** How a generated phase advances; `undefined` leaves the rule out entirely. */
const methodArb = fc.constantFrom('date', 'manual', undefined);

/** Phases with unique ids where every date-advanced phase has an end date. */
const phasesArb = fc
  .uniqueArray(fc.string({ minLength: 1 }), {
    minLength: 1,
    maxLength: MAX_PHASES_PER_DECISION,
  })
  .chain((phaseIds) =>
    fc.tuple(
      ...phaseIds.map((phaseId) =>
        fc
          .tuple(methodArb, endDateArb, fc.boolean())
          .map(([method, endDate, manualHasEndDate]): PhaseInstanceData => {
            const phase: PhaseInstanceData = { phaseId };
            if (method) {
              phase.rules = { advancement: { method } };
            }
            if (method === 'date' || manualHasEndDate) {
              phase.endDate = endDate;
            }
            return phase;
          }),
      ),
    ),
  );

/** A phase list and the position of the current phase in it. */
const phasesAtPosition = phasesArb.chain((phases) =>
  fc.tuple(fc.constant(phases), fc.nat({ max: phases.length - 1 })),
);

const idAt = (phases: readonly PhaseInstanceData[], index: number) => {
  const phase = phases[index];
  if (!phase) {
    throw new Error(`No phase at index ${index}`);
  }
  return phase.phaseId;
};

const isDateAdvanced = (phase: PhaseInstanceData) =>
  phase.rules?.advancement?.method === 'date';

describe('buildExpectedTransitions', () => {
  it('schedules one transition to the next phase for each date-advanced phase the decision has not left', () => {
    fc.assert(
      fc.property(phasesAtPosition, ([phases, current]) => {
        const transitions = buildExpectedTransitions({
          id: INSTANCE_ID,
          phases,
          currentStateId: idAt(phases, current),
        });

        const expectedOrigins = phases
          .slice(current, -1)
          .filter(isDateAdvanced)
          .map((phase) => phase.phaseId);
        expect(transitions.map((t) => t.fromStateId)).toEqual(expectedOrigins);

        for (const transition of transitions) {
          const fromIndex = phases.findIndex(
            (phase) => phase.phaseId === transition.fromStateId,
          );
          expect(transition.processInstanceId).toBe(INSTANCE_ID);
          expect(transition.toStateId).toBe(idAt(phases, fromIndex + 1));
          expect(transition.scheduledDate).toBe(phases[fromIndex]?.endDate);
        }
      }),
    );
  });

  it('only drops transitions as the decision advances, never adds or changes one', () => {
    fc.assert(
      fc.property(phasesAtPosition, ([phases, current]) => {
        fc.pre(current < phases.length - 1);

        const before = buildExpectedTransitions({
          id: INSTANCE_ID,
          phases,
          currentStateId: idAt(phases, current),
        });
        const after = buildExpectedTransitions({
          id: INSTANCE_ID,
          phases,
          currentStateId: idAt(phases, current + 1),
        });

        expect(after).toEqual(
          before.filter((t) => t.fromStateId !== idAt(phases, current)),
        );
      }),
    );
  });

  it('schedules as if nothing has ended when the current phase is unset or not configured', () => {
    fc.assert(
      fc.property(
        phasesArb,
        fc.option(fc.string({ minLength: 1 }), { nil: null }),
        (phases, currentStateId) => {
          fc.pre(phases.every((phase) => phase.phaseId !== currentStateId));

          expect(
            buildExpectedTransitions({
              id: INSTANCE_ID,
              phases,
              currentStateId,
            }),
          ).toEqual(
            buildExpectedTransitions({
              id: INSTANCE_ID,
              phases,
              currentStateId: idAt(phases, 0),
            }),
          );
        },
      ),
    );
  });

  it('rejects a missing end date only on a date-advanced phase it would schedule from', () => {
    fc.assert(
      fc.property(phasesAtPosition, fc.nat(), ([phases, current], position) => {
        const missing = position % phases.length;
        const withoutEndDate = phases.map((phase, index) =>
          index === missing ? { ...phase, endDate: undefined } : phase,
        );
        const build = () =>
          buildExpectedTransitions({
            id: INSTANCE_ID,
            phases: withoutEndDate,
            currentStateId: idAt(phases, current),
          });

        const missingPhase = phases[missing];
        const wouldSchedule =
          missingPhase !== undefined &&
          isDateAdvanced(missingPhase) &&
          missing >= current &&
          missing < phases.length - 1;

        if (wouldSchedule) {
          expect(build).toThrow(ValidationError);
        } else {
          expect(build).not.toThrow();
        }
      }),
    );
  });

  it('rejects an instance with no phases', () => {
    expect(() =>
      buildExpectedTransitions({
        id: INSTANCE_ID,
        phases: [],
        currentStateId: null,
      }),
    ).toThrow(CommonError);
  });
});
