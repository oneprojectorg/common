import { describe, expect, it } from 'vitest';

import { isDecisionComplete } from './decisionCompletion';

const NOW = '2026-06-15T12:00:00.000Z';
const PAST = '2026-06-01T00:00:00.000Z';
const FUTURE = '2026-07-01T00:00:00.000Z';

const phases = [
  { phaseId: 'initial', endDate: PAST },
  { phaseId: 'final', endDate: PAST },
];

describe('isDecisionComplete', () => {
  it('completes a decision sitting in its last phase after its end date', () => {
    expect(
      isDecisionComplete({ phases, currentStateId: 'final', now: NOW }),
    ).toBe(true);
  });

  it('treats an end date equal to now as passed, like transition scheduling', () => {
    expect(
      isDecisionComplete({
        phases: [{ phaseId: 'final', endDate: NOW }],
        currentStateId: 'final',
        now: NOW,
      }),
    ).toBe(true);
  });

  it('stays active while the last phase has not ended', () => {
    expect(
      isDecisionComplete({
        phases: [
          { phaseId: 'initial', endDate: PAST },
          { phaseId: 'final', endDate: FUTURE },
        ],
        currentStateId: 'final',
        now: NOW,
      }),
    ).toBe(false);
  });

  it('stays active when stuck in an earlier phase, however old the dates', () => {
    expect(
      isDecisionComplete({ phases, currentStateId: 'initial', now: NOW }),
    ).toBe(false);
  });

  it('never completes a last phase with no end date', () => {
    expect(
      isDecisionComplete({
        phases: [{ phaseId: 'initial', endDate: PAST }, { phaseId: 'final' }],
        currentStateId: 'final',
        now: NOW,
      }),
    ).toBe(false);
  });

  it('fails closed on a missing current state, no phases, or a bad date', () => {
    expect(isDecisionComplete({ phases, currentStateId: null, now: NOW })).toBe(
      false,
    );
    expect(
      isDecisionComplete({ phases: [], currentStateId: 'final', now: NOW }),
    ).toBe(false);
    expect(
      isDecisionComplete({
        phases: [{ phaseId: 'final', endDate: 'not-a-date' }],
        currentStateId: 'final',
        now: NOW,
      }),
    ).toBe(false);
  });

  it('reads a date-only end date as midnight UTC', () => {
    expect(
      isDecisionComplete({
        phases: [{ phaseId: 'final', endDate: '2026-06-15' }],
        currentStateId: 'final',
        now: NOW,
      }),
    ).toBe(true);
    expect(
      isDecisionComplete({
        phases: [{ phaseId: 'final', endDate: '2026-06-16' }],
        currentStateId: 'final',
        now: NOW,
      }),
    ).toBe(false);
  });
});
