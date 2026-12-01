import { vi } from 'vitest';

/** One object per worker, so the spies keep their identity across test files. */
const spies = {
  invalidate: vi.fn(),
  invalidateMultiple: vi.fn(),
};

export async function cacheMock() {
  const actual = await vi.importActual<typeof import('@op/cache')>('@op/cache');
  spies.invalidate.mockImplementation(actual.invalidate);
  spies.invalidateMultiple.mockImplementation(actual.invalidateMultiple);
  return { ...actual, ...spies };
}
