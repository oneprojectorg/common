// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { useLaunchScrollKeep as UseLaunchScrollKeep } from './useLaunchScrollKeep';

const DRAFT_SLUG = '3f2c9b1e-draft';
const LIVE_SLUG = 'community-fund';

let useLaunchScrollKeep: typeof UseLaunchScrollKeep;

beforeEach(async () => {
  vi.resetModules();
  ({ useLaunchScrollKeep } = await import('./useLaunchScrollKeep'));
});

afterEach(() => {
  vi.useRealTimers();
});

function Page({
  slug,
  top = 0,
  onKeep,
}: {
  slug: string;
  top?: number;
  onKeep?: (keep: (liveSlug: string) => void) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const keep = useLaunchScrollKeep({ slug, scrollRef });
  onKeep?.(keep);
  return (
    <div
      data-testid="scroller"
      ref={(element) => {
        if (element) {
          element.scrollTop = top;
        }
        scrollRef.current = element;
      }}
    />
  );
}

const leaveDraftScrolledTo = (top: number) => {
  let keep: ((liveSlug: string) => void) | undefined;
  const draft = render(
    <Page slug={DRAFT_SLUG} top={top} onKeep={(next) => (keep = next)} />,
  );
  keep?.(LIVE_SLUG);
  draft.unmount();
};

const arriveAt = (slug: string) => {
  const page = render(<Page slug={slug} />);
  const { scrollTop } = page.getByTestId('scroller');
  page.unmount();
  return scrollTop;
};

describe('useLaunchScrollKeep', () => {
  it('opens the live page where the admin was on the draft when it moved', () => {
    leaveDraftScrolledTo(640);

    expect(arriveAt(LIVE_SLUG)).toBe(640);
  });

  it('keeps the place for one arrival only', () => {
    leaveDraftScrolledTo(640);

    expect(arriveAt(LIVE_SLUG)).toBe(640);
    expect(arriveAt(LIVE_SLUG)).toBe(0);
  });

  it('drops the place when another page opens before the live one', () => {
    leaveDraftScrolledTo(640);

    expect(arriveAt('another-process')).toBe(0);
    expect(arriveAt(LIVE_SLUG)).toBe(0);
  });

  it('drops the place when the live page does not open soon after the move', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    leaveDraftScrolledTo(640);
    vi.setSystemTime(Date.now() + 10_000);

    expect(arriveAt(LIVE_SLUG)).toBe(0);
  });
});
