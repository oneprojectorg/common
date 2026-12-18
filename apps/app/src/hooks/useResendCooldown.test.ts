// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useResendCooldown } from './useResendCooldown';

describe('useResendCooldown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts at zero', () => {
    const { result } = renderHook(() => useResendCooldown());

    expect(result.current.secondsLeft).toBe(0);
  });

  it('counts down to zero and stops', () => {
    const { result } = renderHook(() => useResendCooldown());

    act(() => result.current.start(30));
    expect(result.current.secondsLeft).toBe(30);

    act(() => vi.advanceTimersByTime(10_000));
    expect(result.current.secondsLeft).toBe(20);

    act(() => vi.advanceTimersByTime(20_000));
    expect(result.current.secondsLeft).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('re-renders once a second, not on every tick', () => {
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useResendCooldown();
    });

    act(() => result.current.start(30));
    const rendersAtStart = renders;
    for (let tick = 0; tick < 20; tick += 1) {
      act(() => vi.advanceTimersByTime(250));
    }

    expect(result.current.secondsLeft).toBe(25);
    expect(renders - rendersAtStart).toBe(5);
  });

  it('restarts with a new wait', () => {
    const { result } = renderHook(() => useResendCooldown());

    act(() => result.current.start(30));
    act(() => vi.advanceTimersByTime(25_000));
    act(() => result.current.start(8));

    expect(result.current.secondsLeft).toBe(8);
  });

  it('stays right after a long jump in time, as in a background tab', () => {
    const { result } = renderHook(() => useResendCooldown());

    act(() => result.current.start(30));
    act(() => {
      vi.setSystemTime(Date.now() + 29_000);
      vi.advanceTimersByTime(250);
    });

    expect(result.current.secondsLeft).toBe(1);
  });

  it('clears on reset', () => {
    const { result } = renderHook(() => useResendCooldown());

    act(() => result.current.start(30));
    act(() => result.current.reset());

    expect(result.current.secondsLeft).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops its timer on unmount', () => {
    const { result, unmount } = renderHook(() => useResendCooldown());

    act(() => result.current.start(30));
    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });
});
