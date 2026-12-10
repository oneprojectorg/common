// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { markLaunched, useLaunchEntrance } from './useLaunchEntrance';

const motion = { isReduced: false };
const onLive = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('reduce') && motion.isReduced,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

afterEach(() => {
  // Spends a mark a test left unused.
  renderHook(() => useLaunchEntrance('community-fund', onLive));
  vi.useRealTimers();
  vi.unstubAllGlobals();
  onLive.mockClear();
  motion.isReduced = false;
});

describe('useLaunchEntrance', () => {
  it('plays once on the page of the process just launched, then ends', () => {
    markLaunched('community-fund');
    const { result } = renderHook(
      () => useLaunchEntrance('community-fund', onLive),
      {
        wrapper: StrictMode,
      },
    );

    expect(result.current).toBe(true);
    act(() => vi.advanceTimersByTime(759));
    expect(result.current).toBe(true);
    expect(onLive).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe(false);
    expect(onLive).toHaveBeenCalledTimes(1);

    const { result: revisit } = renderHook(() =>
      useLaunchEntrance('community-fund', onLive),
    );
    expect(revisit.current).toBe(false);
  });

  it('does not play on a later visit when the launched page never showed', () => {
    markLaunched('community-fund');
    act(() => vi.advanceTimersByTime(10_000));
    const { result } = renderHook(() =>
      useLaunchEntrance('community-fund', onLive),
    );

    expect(result.current).toBe(false);
  });

  it('does not play on another process page', () => {
    markLaunched('community-fund');
    const { result } = renderHook(() =>
      useLaunchEntrance('another-fund', onLive),
    );

    expect(result.current).toBe(false);
  });

  it('does not play under reduced motion, and says it is live at once', () => {
    motion.isReduced = true;
    markLaunched('community-fund');
    const { result } = renderHook(
      () => useLaunchEntrance('community-fund', onLive),
      { wrapper: StrictMode },
    );

    expect(result.current).toBe(false);
    act(() => vi.advanceTimersByTime(0));
    expect(onLive).toHaveBeenCalledTimes(1);
  });

  it('does not play when nothing was launched', () => {
    const { result } = renderHook(() =>
      useLaunchEntrance('community-fund', onLive),
    );
    act(() => vi.advanceTimersByTime(1000));

    expect(result.current).toBe(false);
    expect(onLive).not.toHaveBeenCalled();
  });
});
