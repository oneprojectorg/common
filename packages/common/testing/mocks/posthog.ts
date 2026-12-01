import { vi } from 'vitest';

// The shared '@op/analytics/client' stub answers getAllFlags through this spy,
// so a test can set the flags PostHog reports. The default is an empty map,
// which every flag reads as off.
export const mockGetAllFlags = vi.fn(
  async (): Promise<Record<string, string | boolean>> => ({}),
);
