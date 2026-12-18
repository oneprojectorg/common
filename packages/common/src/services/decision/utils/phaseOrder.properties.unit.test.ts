import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { isLastPhase } from '../schemas/instanceData';
import {
  MAX_PHASES_PER_DECISION,
  getPhaseIndex,
  getPreviousPhases,
  hasPhaseEnded,
  isPhaseAtOrBefore,
} from './phaseOrder';

const phaseIdArb = fc.string({ minLength: 1 });

/** A phase list of any allowed length, with unique ids. */
const phasesArb = fc
  .uniqueArray(phaseIdArb, {
    minLength: 1,
    maxLength: MAX_PHASES_PER_DECISION,
  })
  .map((phaseIds) => phaseIds.map((phaseId) => ({ phaseId })));

/** A phase list plus `count` positions in it (repeats allowed). */
const phasesWithPositions = <Count extends number>(count: Count) =>
  phasesArb.chain((phases) =>
    fc.tuple(
      fc.constant(phases),
      fc.array(fc.nat({ max: phases.length - 1 }), {
        minLength: count,
        maxLength: count,
      }),
    ),
  );

/** A phase list plus an id that is not in it. */
const phasesWithUnknownId = fc
  .tuple(phasesArb, phaseIdArb)
  .filter(([phases, unknownId]) =>
    phases.every((phase) => phase.phaseId !== unknownId),
  );

const idAt = (phases: readonly { phaseId: string }[], index: number) => {
  const phase = phases[index];
  if (!phase) {
    throw new Error(`No phase at index ${index}`);
  }
  return phase.phaseId;
};

describe('phase order properties', () => {
  it('finds every configured phase at its own position', () => {
    fc.assert(
      fc.property(phasesWithPositions(1), ([phases, [index = 0]]) => {
        expect(getPhaseIndex({ phases }, idAt(phases, index))).toBe(index);
      }),
    );
  });

  it('orders configured phases totally: reflexive, antisymmetric, transitive and comparable', () => {
    fc.assert(
      fc.property(phasesWithPositions(3), ([phases, [a = 0, b = 0, c = 0]]) => {
        const source = { phases };
        const atOrBefore = (x: number, y: number) =>
          isPhaseAtOrBefore(source, idAt(phases, x), idAt(phases, y));

        expect(atOrBefore(a, a)).toBe(true);
        expect(atOrBefore(a, b) || atOrBefore(b, a)).toBe(true);
        if (atOrBefore(a, b) && atOrBefore(b, a)) {
          expect(a).toBe(b);
        }
        if (atOrBefore(a, b) && atOrBefore(b, c)) {
          expect(atOrBefore(a, c)).toBe(true);
        }
      }),
    );
  });

  it('treats a phase as ended exactly when the current phase is strictly after it', () => {
    fc.assert(
      fc.property(
        phasesWithPositions(2),
        ([phases, [target = 0, current = 0]]) => {
          const source = { phases };
          const targetId = idAt(phases, target);
          const currentId = idAt(phases, current);

          expect(hasPhaseEnded(source, targetId, currentId)).toBe(
            target < current,
          );
          // "Ended" is the complement of "the current phase is at or before it".
          expect(hasPhaseEnded(source, targetId, currentId)).toBe(
            !isPhaseAtOrBefore(source, currentId, targetId),
          );
        },
      ),
    );
  });

  it('never re-opens an ended phase as the decision moves forward', () => {
    fc.assert(
      fc.property(phasesWithPositions(1), ([phases, [target = 0]]) => {
        const source = { phases };
        const endedAtEachStep = phases.map((current) =>
          hasPhaseEnded(source, idAt(phases, target), current.phaseId),
        );

        // Once true it stays true: no `true` is ever followed by a `false`.
        const firstEnded = endedAtEachStep.indexOf(true);
        const fromFirstEnded =
          firstEnded === -1 ? [] : endedAtEachStep.slice(firstEnded);
        expect(fromFirstEnded).not.toContain(false);
      }),
    );
  });

  it('returns as previous phases exactly the phases that have ended, in order', () => {
    fc.assert(
      fc.property(phasesWithPositions(1), ([phases, [current = 0]]) => {
        const source = { phases };
        const currentId = idAt(phases, current);

        expect(getPreviousPhases(source, currentId)).toEqual(
          phases.filter((phase) =>
            hasPhaseEnded(source, phase.phaseId, currentId),
          ),
        );
        // Stated without the helpers too, so a bug they share cannot hide.
        expect(getPreviousPhases(source, currentId)).toEqual(
          phases.slice(0, current),
        );
      }),
    );
  });

  it('recognises exactly one phase as the last', () => {
    fc.assert(
      fc.property(phasesArb, (phases) => {
        const lastPhases = phases.filter((phase) =>
          isLastPhase(phase.phaseId, phases),
        );

        expect(lastPhases).toEqual([phases[phases.length - 1]]);
      }),
    );
  });

  it('fails closed on a phase that is not configured', () => {
    fc.assert(
      fc.property(
        phasesWithUnknownId,
        fc.nat(),
        ([phases, unknownId], position) => {
          const source = { phases };
          const knownId = idAt(phases, position % phases.length);

          expect(getPhaseIndex(source, unknownId)).toBe(-1);
          expect(isPhaseAtOrBefore(source, unknownId, knownId)).toBe(false);
          expect(isPhaseAtOrBefore(source, knownId, unknownId)).toBe(false);
          expect(hasPhaseEnded(source, unknownId, knownId)).toBe(false);
          expect(hasPhaseEnded(source, knownId, unknownId)).toBe(false);
          expect(getPreviousPhases(source, unknownId)).toEqual([]);
          expect(isLastPhase(unknownId, phases)).toBe(false);
        },
      ),
    );
  });

  it('treats no phase as ended while the current phase is unset', () => {
    fc.assert(
      fc.property(
        phasesWithPositions(1),
        fc.constantFrom(null, undefined),
        ([phases, [target = 0]], currentStateId) => {
          expect(
            hasPhaseEnded({ phases }, idAt(phases, target), currentStateId),
          ).toBe(false);
          expect(isLastPhase(currentStateId, phases)).toBe(false);
        },
      ),
    );
  });
});
