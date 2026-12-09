// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PhaseCard, type PhaseCardProps } from './index';

const PHASE: PhaseCardProps = {
  name: 'Review',
  startDate: '2026-12-09T00:00:00.000Z',
  endDate: '2026-12-20T23:59:59.999Z',
  locale: 'en-US',
  state: 'upcoming',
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
  'PhaseCard viewed from %s',
  (timeZone) => {
    beforeEach(() => stubViewerTimeZone(timeZone));

    it('shows the days the phase was saved with on a resting card', () => {
      act(() => root.render(<PhaseCard {...PHASE} />));

      expect(container.textContent).toContain('Dec 9 - Dec 20');
    });

    it('shows the days the phase was saved with on an editing card', () => {
      act(() =>
        root.render(<PhaseCard {...PHASE} editLink={<a href="/" />} />),
      );

      expect(container.textContent).toContain('Dec 9 - Dec 20');
    });
  },
);

describe('PhaseCard given a time zone', () => {
  it('shows the days in that zone on a resting and an editing card', () => {
    act(() => root.render(<PhaseCard {...PHASE} timeZone="Asia/Tokyo" />));
    const resting = container.textContent;

    act(() =>
      root.render(
        <PhaseCard
          {...PHASE}
          timeZone="Asia/Tokyo"
          editLink={<a href="/" />}
        />,
      ),
    );

    expect(resting).toContain('Dec 9 - Dec 21');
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
