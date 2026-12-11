// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { useRef } from 'react';
import { describe, expect, it } from 'vitest';

import { useLaunchScrollKeep } from './useLaunchScrollKeep';

const DRAFT_SLUG = '3f2c9b1e-draft';
const LIVE_SLUG = 'community-fund';

type ScrollKeep = ReturnType<typeof useLaunchScrollKeep>;

function Page({
  slug,
  top = 0,
  onKeep,
}: {
  slug: string;
  top?: number;
  onKeep?: (keep: ScrollKeep) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollKeep = useLaunchScrollKeep({ slug, scrollRef });
  onKeep?.(scrollKeep);
  return (
    <div
      data-testid="scroller"
      ref={(element) => {
        if (element && top) {
          element.scrollTop = top;
        }
        scrollRef.current = element;
      }}
    />
  );
}

const leaveDraftScrolledTo = (top: number, liveSlug: string | null) => {
  let scrollKeep: ScrollKeep | undefined;
  const draft = render(
    <Page slug={DRAFT_SLUG} top={top} onKeep={(keep) => (scrollKeep = keep)} />,
  );
  if (liveSlug) {
    scrollKeep?.onGoLive(liveSlug);
  }
  scrollKeep?.keep();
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
    leaveDraftScrolledTo(640, LIVE_SLUG);

    expect(arriveAt(LIVE_SLUG)).toBe(640);
  });

  it('keeps the place for the live page only, and only once', () => {
    leaveDraftScrolledTo(640, LIVE_SLUG);

    expect(arriveAt('another-process')).toBe(0);
    expect(arriveAt(LIVE_SLUG)).toBe(0);
  });

  it('keeps nothing when no launch is going live', () => {
    leaveDraftScrolledTo(640, null);

    expect(arriveAt(LIVE_SLUG)).toBe(0);
  });
});
