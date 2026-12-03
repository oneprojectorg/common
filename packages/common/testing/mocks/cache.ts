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
