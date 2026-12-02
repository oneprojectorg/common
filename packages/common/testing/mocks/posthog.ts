import { vi } from 'vitest';

/** One spy per worker, so cached `@op/analytics` modules and tests share it. */
export const mockPosthogCapture = vi.fn();

export const posthogClientMock = {
  default: () => ({
    capture: mockPosthogCapture,
    identify() {},
    async flush() {},
    async shutdown() {},
  }),
};
