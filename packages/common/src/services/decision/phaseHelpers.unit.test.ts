import { describe, expect, it, vi } from 'vitest';

import { ValidationError } from '../../utils';
import {
  assertPhaseNamesFit,
  assertPhasesCanBeMinted,
  assertStartedPhasesKept,
} from './phaseHelpers';
import { MAX_PHASE_NAME_LENGTH } from './schemas/phaseName';
import {
  CURRENT_PHASE_MISSING,
  STARTED_PHASES_LOCKED,
} from './utils/phaseOrder';

vi.mock('@op/db/client', () => ({ db: {} }));
vi.mock('../assert', () => ({ assertProfileAccess: vi.fn() }));

describe('assertPhasesCanBeMinted', () => {
  it('accepts distinct ids', () => {
    expect(() =>
      assertPhasesCanBeMinted([
        { phaseId: 'submission', name: 'Submission' },
        { phaseId: 'voting' },
      ]),
    ).not.toThrow();
  });

  it.for([
    {
      label: 'a phase with no id',
      message: /There is a phase with no id/,
      phases: [{ phaseId: '', name: 'Submission' }],
    },
    {
      label: 'two phases with one id',
      message: /There are two phases with the id "submission"/,
      phases: [{ phaseId: 'submission' }, { phaseId: 'submission' }],
    },
  ])('refuses $label', ({ message, phases }) => {
    expect(() => assertPhasesCanBeMinted(phases)).toThrow(ValidationError);
    expect(() => assertPhasesCanBeMinted(phases)).toThrow(message);
  });
});

describe('assertPhaseNamesFit', () => {
  it('accepts a name of exactly the maximum length', () => {
    expect(() =>
      assertPhaseNamesFit([
        { phaseId: 'submission', name: 'x'.repeat(MAX_PHASE_NAME_LENGTH) },
      ]),
    ).not.toThrow();
  });

  it('refuses a name over the maximum length', () => {
    const phases = [
      { phaseId: 'submission', name: 'x'.repeat(MAX_PHASE_NAME_LENGTH + 1) },
    ];
    expect(() => assertPhaseNamesFit(phases)).toThrow(ValidationError);
    expect(() => assertPhaseNamesFit(phases)).toThrow(/at most 256/);
  });
});

describe('assertStartedPhasesKept', () => {
  const before = ['submission', 'review', 'voting', 'appeals', 'results'];
  const assertAfter =
    (after: string[], currentStateId: string | null = 'voting') =>
    () =>
      assertStartedPhasesKept({ before, after, currentStateId });

  it.for([
    { label: 'an unchanged list', after: before },
    {
      label: 'a phase added after the current one',
      after: ['submission', 'review', 'voting', 'extra', 'appeals', 'results'],
    },
    {
      label: 'a phase removed after the current one',
      after: ['submission', 'review', 'voting', 'results'],
    },
    {
      label: 'phases reordered after the current one',
      after: ['submission', 'review', 'voting', 'results', 'appeals'],
    },
  ])('accepts $label', ({ after }) => {
    expect(assertAfter(after)).not.toThrow();
  });

  it.for([
    {
      label: 'a past phase deleted',
      after: ['submission', 'voting', 'appeals', 'results'],
    },
    {
      label: 'a phase inserted before the current one',
      after: ['submission', 'review', 'extra', 'voting', 'appeals', 'results'],
    },
    {
      label: 'past phases swapped',
      after: ['review', 'submission', 'voting', 'appeals', 'results'],
    },
    {
      label: 'the current phase moved later',
      after: ['submission', 'review', 'appeals', 'voting', 'results'],
    },
    {
      label: 'the current phase deleted',
      after: ['submission', 'review', 'appeals', 'results'],
    },
  ])('refuses $label', ({ after }) => {
    expect(assertAfter(after)).toThrow(ValidationError);
    expect(assertAfter(after)).toThrow(STARTED_PHASES_LOCKED);
  });

  it('accepts any change when the decision has no current phase', () => {
    expect(assertAfter(['results', 'voting'], null)).not.toThrow();
  });

  it('refuses a structure change when the current phase is not in the list', () => {
    expect(assertAfter(['submission'], 'gone')).toThrow(CURRENT_PHASE_MISSING);
  });

  it('accepts an unchanged list when the current phase is not in the list', () => {
    expect(assertAfter(before, 'gone')).not.toThrow();
  });
});
