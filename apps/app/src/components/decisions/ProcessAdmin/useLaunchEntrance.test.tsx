// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { markLaunched, useLaunchEntrance } from './useLaunchEntrance';

const motion = { isReduced: false };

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
  renderHook(() => useLaunchEntrance('community-fund'));
  vi.useRealTimers();
  vi.unstubAllGlobals();
  motion.isReduced = false;
});

describe('useLaunchEntrance', () => {
  it('plays once on the page of the process just launched, then ends', () => {
    markLaunched('community-fund');
    const { result } = renderHook(() => useLaunchEntrance('community-fund'), {
      wrapper: StrictMode,
    });

    expect(result.current).toBe(true);
    act(() => vi.advanceTimersByTime(1539));
    expect(result.current).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe(false);

    const { result: revisit } = renderHook(() =>
      useLaunchEntrance('community-fund'),
    );
    expect(revisit.current).toBe(false);
  });

  it('does not play on a later visit when the launched page never showed', () => {
    markLaunched('community-fund');
    act(() => vi.advanceTimersByTime(10_000));
    const { result } = renderHook(() => useLaunchEntrance('community-fund'));

    expect(result.current).toBe(false);
  });

  it('does not play on another process page', () => {
    markLaunched('community-fund');
    const { result } = renderHook(() => useLaunchEntrance('another-fund'));

    expect(result.current).toBe(false);
  });

  it('does not play under reduced motion', () => {
    motion.isReduced = true;
    markLaunched('community-fund');
    const { result } = renderHook(() => useLaunchEntrance('community-fund'));

    expect(result.current).toBe(false);
  });

  it('does not play when nothing was launched', () => {
    const { result } = renderHook(() => useLaunchEntrance('community-fund'));

    expect(result.current).toBe(false);
  });
});
