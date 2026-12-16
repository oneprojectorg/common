import type { RedisIncrementResult } from '@op/cache';
import { vi } from 'vitest';

// Default `disabled` mirrors the test environment, which runs no Redis. A
// test that drives the counter queues values with mockResolvedValueOnce so
// nothing leaks past its own case.
export const mockIncrementWithStatus = vi.fn(
  async (_: {
    key: string;
    ttlSeconds: number;
  }): Promise<RedisIncrementResult> => ({
    status: 'disabled',
  }),
);

/** One object per worker, so the spies keep their identity across test files. */
const spies = {
  invalidateMultiple: vi.fn(),
};

type CacheModule = typeof import('@op/cache');

let mockedModule: CacheModule | undefined;

export async function cacheMock(): Promise<CacheModule> {
  if (mockedModule) {
    return mockedModule;
  }
  const actual = await vi.importActual<CacheModule>('@op/cache');
  spies.invalidateMultiple.mockImplementation(actual.invalidateMultiple);
  mockedModule = {
    ...actual,
    ...spies,
    incrementWithStatus: mockIncrementWithStatus,
  };
  return mockedModule;
}
