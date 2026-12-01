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
  invalidate: vi.fn(),
  invalidateMultiple: vi.fn(),
};

export async function cacheMock() {
  const actual = await vi.importActual<typeof import('@op/cache')>('@op/cache');
  spies.invalidate.mockImplementation(actual.invalidate);
  spies.invalidateMultiple.mockImplementation(actual.invalidateMultiple);
  return { ...actual, ...spies, incrementWithStatus: mockIncrementWithStatus };
}
