import { getProjectPhaseKind } from '@op/common/client';
import { describe, expect, it } from 'vitest';

import { getProjectStatusDot } from './projectStatus';

describe('getProjectStatusDot', () => {
  it('gives each place in a list of phases the dot of its kind when the phase has no color', () => {
    const dots = [0, 1, 2, 3].map((index) =>
      getProjectStatusDot({
        status: {
          kind: getProjectPhaseKind({ index, phaseCount: 4 }),
          color: null,
        },
      }),
    );

    expect(dots).toEqual([
      { intent: 'subtle', appearance: 'hollow' },
      { intent: 'primary' },
      { intent: 'primary' },
      { intent: 'success' },
    ]);
  });

  it('gives a phase with a color a filled dot in that color, whatever its place', () => {
    expect(
      getProjectStatusDot({ status: { kind: 'not_started', color: 'purple' } }),
    ).toEqual({ swatch: 'purple' });
  });

  it('gives dropped a filled grey dot and archived a hollow one', () => {
    expect(
      getProjectStatusDot({ status: { kind: 'dropped', color: null } }),
    ).toEqual({ intent: 'neutral' });
    expect(
      getProjectStatusDot({ status: { kind: 'archived', color: null } }),
    ).toEqual({ intent: 'neutral', appearance: 'hollow' });
  });

  it('gives a project on hold the warning dot over the color of its phase', () => {
    expect(
      getProjectStatusDot({
        status: { kind: 'in_progress', color: 'blue' },
        onHold: true,
      }),
    ).toEqual({ intent: 'warning' });
  });
});
