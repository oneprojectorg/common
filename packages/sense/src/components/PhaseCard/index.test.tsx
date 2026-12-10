// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubViewerTimeZone } from '../../testing/stubViewerTimeZone';
import { PhaseCard, type PhaseCardProps } from './index';

const PHASE: PhaseCardProps = {
  name: 'Review',
  startDate: '2026-12-09T00:00:00.000Z',
  endDate: '2026-12-20T23:59:59.999Z',
  locale: 'en-US',
  state: 'upcoming',
};

const CARDS: Array<[string, Partial<PhaseCardProps>]> = [
  ['a completed card', { state: 'completed' }],
  ['a current card', { state: 'current' }],
  ['an upcoming card', { state: 'upcoming' }],
  ['an advanceable card', { isAdvanceable: true, onAdvance: () => {} }],
  ['an editing card', { editLink: <a href="/" /> }],
  ['a setup card', { editLink: <a href="/" />, needsSetup: true }],
];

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
  vi.unstubAllEnvs();
});

describe.each(['America/New_York', 'Asia/Beirut'])(
  'PhaseCard viewed from %s',
  (timeZone) => {
    beforeEach(() => stubViewerTimeZone(timeZone));

    it.each(CARDS)(
      'shows the days the phase was saved with on %s',
      (_, props) => {
        act(() => root.render(<PhaseCard {...PHASE} {...props} />));

        expect(container.textContent).toContain('Dec 9 - Dec 20');
      },
    );
  },
);

describe('PhaseCard given a time zone', () => {
  it.each(CARDS)('shows the days in that zone on %s', (_, props) => {
    act(() =>
      root.render(<PhaseCard {...PHASE} {...props} timeZone="Asia/Tokyo" />),
    );

    expect(container.textContent).toContain('Dec 9 - Dec 21');
  });
});

describe('PhaseCard with no dates', () => {
  it.each([
    ['an editing card', { editLink: <a href="/" /> }],
    ['a setup card', { editLink: <a href="/" />, needsSetup: true }],
  ])('says so on %s', (_, props) => {
    act(() =>
      root.render(
        <PhaseCard
          {...PHASE}
          {...props}
          startDate={undefined}
          endDate={undefined}
          noDatesLabel="No dates yet"
        />,
      ),
    );

    expect(container.textContent).toContain('No dates yet');
  });
});
