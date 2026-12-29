// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { useAdminScrollKeep as UseAdminScrollKeep } from './useAdminScrollKeep';

const DRAFT_PATH = '/en/decisions/3f2c9b1e-draft';
const LIVE_SLUG = 'community-fund';
const LIVE_PATH = `/en/decisions/${LIVE_SLUG}`;
const PHASE_PATH = `${LIVE_PATH}/phase/a1b2c3d4`;

let useAdminScrollKeep: typeof UseAdminScrollKeep;

beforeEach(async () => {
  window.history.replaceState(null, '', '/');
  vi.resetModules();
  ({ useAdminScrollKeep } = await import('./useAdminScrollKeep'));
});

afterEach(() => {
  vi.useRealTimers();
});

function Page({
  onKeep,
}: {
  onKeep?: (keep: (liveSlug: string) => void) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const keep = useAdminScrollKeep(scrollRef);
  onKeep?.(keep);
  return <div data-testid="scroller" ref={scrollRef} />;
}

/** Opens the page at `path` and scrolls it to `top`; returns how to leave it. */
const visit = (path: string, top = 0) => {
  window.history.pushState(null, '', path);
  let keep: ((liveSlug: string) => void) | undefined;
  const page = render(<Page onKeep={(next) => (keep = next)} />);
  const scroller = page.getByTestId('scroller');
  if (top) {
    scroller.scrollTop = top;
    scroller.dispatchEvent(new Event('scroll'));
  }
  return {
    launch: () => {
      keep?.(LIVE_SLUG);
      page.unmount();
    },
    leave: () => page.unmount(),
  };
};

/** Opens the page at `path` as a link or address would, and says where it starts. */
const arriveAt = (path: string) => {
  window.history.pushState(null, '', path);
  return openHere();
};

/** Opens the page at `path` as Back or Forward would, and says where it starts. */
const traverseTo = (path: string) => {
  window.history.replaceState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
  return openHere();
};

const openHere = () => {
  const page = render(<Page />);
  const { scrollTop } = page.getByTestId('scroller');
  page.unmount();
  return scrollTop;
};

describe('useAdminScrollKeep', () => {
  describe('when a launch moves the page to the live address', () => {
    it('opens the live page where the admin was on the draft', () => {
      visit(DRAFT_PATH, 640).launch();

      expect(arriveAt(LIVE_PATH)).toBe(640);
    });

    it('keeps the place for one arrival only', () => {
      visit(DRAFT_PATH, 640).launch();

      expect(arriveAt(LIVE_PATH)).toBe(640);
      expect(arriveAt(LIVE_PATH)).toBe(0);
    });

    it('drops the place when another page opens before the live one', () => {
      visit(DRAFT_PATH, 640).launch();

      expect(arriveAt('/en/decisions/another-process')).toBe(0);
      expect(arriveAt(LIVE_PATH)).toBe(0);
    });

    it('drops the place when the live page does not open soon after the move', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      visit(DRAFT_PATH, 640).launch();
      vi.setSystemTime(Date.now() + 10_000);

      expect(arriveAt(LIVE_PATH)).toBe(0);
    });
  });

  describe('on Back and Forward', () => {
    it('returns to the place the admin left on Back, and to the next page on Forward', () => {
      visit(LIVE_PATH, 640).leave();
      visit(PHASE_PATH, 300).leave();

      expect(traverseTo(LIVE_PATH)).toBe(640);
      expect(traverseTo(PHASE_PATH)).toBe(300);
    });

    it('starts at the top on a visit by link or address', () => {
      visit(LIVE_PATH, 640).leave();

      expect(arriveAt(LIVE_PATH)).toBe(0);
    });

    it('keeps the place of the latest visit, not an earlier one', () => {
      visit(LIVE_PATH, 640).leave();
      visit(LIVE_PATH).leave();

      expect(traverseTo(LIVE_PATH)).toBe(0);
    });
  });
});
