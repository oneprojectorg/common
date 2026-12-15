// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useLaunchPlay } from './useLaunchPlay';

const { replace, ensureData } = vi.hoisted(() => ({
  replace: vi.fn(),
  ensureData: vi.fn(),
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({
      decision: { getDecisionBySlug: { ensureData, prefetch: vi.fn() } },
    }),
  },
}));
vi.mock('@/lib/i18n', () => ({ useRouter: () => ({ replace }) }));

const LIVE_SLUG = 'community-fund';

const goLive = ({ isReducedMotion }: { isReducedMotion: boolean }) => {
  const matchMedia = window.matchMedia;
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    ...matchMedia(query),
    matches: isReducedMotion && query === '(prefers-reduced-motion: reduce)',
  }));
  const onLive = vi.fn();
  const onFocus = vi.fn();
  const { result } = renderHook(() =>
    useLaunchPlay({ slug: '3f2c9b1e-draft', onLive, onFocus }),
  );
  act(() => result.current.handoff.onGoLive(LIVE_SLUG));
  return { onLive, onFocus };
};

beforeEach(() => {
  vi.useFakeTimers();
  ensureData.mockResolvedValue({});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  replace.mockReset();
  ensureData.mockReset();
});

describe('useLaunchPlay', () => {
  it('moves to the live process once the change has played', async () => {
    const { onLive, onFocus } = goLive({ isReducedMotion: false });

    await act(() => vi.advanceTimersByTimeAsync(240 + 1299));
    expect(replace).not.toHaveBeenCalled();

    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(onLive).toHaveBeenCalledTimes(1);
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith(`/decisions/${LIVE_SLUG}`, {
      scroll: false,
    });
  });

  it('moves to the live process once the dialog has gone when the admin prefers reduced motion', async () => {
    const { onLive, onFocus } = goLive({ isReducedMotion: true });

    await act(() => vi.advanceTimersByTimeAsync(239));
    expect(replace).not.toHaveBeenCalled();

    await act(() => vi.advanceTimersByTimeAsync(2));
    expect(onLive).toHaveBeenCalledTimes(1);
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith(`/decisions/${LIVE_SLUG}`, {
      scroll: false,
    });
  });
});
