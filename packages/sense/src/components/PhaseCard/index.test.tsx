// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PhaseCard, type PhaseCardProps } from './index';

// 02:00 UTC on 1 March is still 28 February in Los Angeles.
const PHASE: PhaseCardProps = {
  name: 'Review',
  startDate: '2026-03-01T02:00:00.000Z',
  locale: 'en-US',
  state: 'upcoming',
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  const resolved = Intl.DateTimeFormat().resolvedOptions();
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
    ...resolved,
    timeZone: 'America/Los_Angeles',
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe('PhaseCard', () => {
  it('dates an editing card in the viewer time zone, like a resting card', () => {
    act(() => root.render(<PhaseCard {...PHASE} />));
    const resting = container.textContent;

    act(() => root.render(<PhaseCard {...PHASE} editLink={<a href="/" />} />));

    expect(resting).toContain('Feb 28');
    expect(container.textContent).toContain('Feb 28');
  });
});
