// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PhaseStepper } from './index';

const PHASE = {
  id: 'review',
  name: 'Review',
  startDate: '2026-12-09T00:00:00.000Z',
  endDate: '2026-12-20T23:59:59.999Z',
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe.each(['America/New_York', 'Asia/Beirut'])(
  'PhaseStepper viewed from %s',
  (timeZone) => {
    beforeEach(() => stubViewerTimeZone(timeZone));

    it('shows the days the phase was saved with', () => {
      act(() =>
        root.render(
          <PhaseStepper
            phases={[PHASE]}
            currentPhaseId={PHASE.id}
            locale="en-US"
          />,
        ),
      );

      expect(container.textContent).toContain('Dec 9 - Dec 20');
    });
  },
);

describe('PhaseStepper given a time zone', () => {
  it('shows the days in that zone', () => {
    act(() =>
      root.render(
        <PhaseStepper
          phases={[PHASE]}
          currentPhaseId={PHASE.id}
          locale="en-US"
          timeZone="Asia/Tokyo"
        />,
      ),
    );

    expect(container.textContent).toContain('Dec 9 - Dec 21');
  });
});

function stubViewerTimeZone(timeZone: string) {
  const resolved = Intl.DateTimeFormat().resolvedOptions();
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
    ...resolved,
    timeZone,
  });
}
