import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  OLD_DECISION_PAGE_COOKIE,
  isOldDecisionPageRequested,
} from './isOldDecisionPageRequested';

const mocks = vi.hoisted(() => ({
  cookieValue: vi.fn<() => string | undefined>(),
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value =
        name === OLD_DECISION_PAGE_COOKIE ? mocks.cookieValue() : undefined;
      return value === undefined ? undefined : { name, value };
    },
  }),
}));

describe('isOldDecisionPageRequested', () => {
  beforeEach(() => {
    mocks.cookieValue.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('honours the cookie in an e2e build', async () => {
    vi.stubEnv('NEXT_PUBLIC_E2E', 'true');
    mocks.cookieValue.mockReturnValue('1');

    await expect(isOldDecisionPageRequested()).resolves.toBe(true);
  });

  it('keeps the new page in an e2e build without the cookie', async () => {
    vi.stubEnv('NEXT_PUBLIC_E2E', 'true');

    await expect(isOldDecisionPageRequested()).resolves.toBe(false);
  });

  it('ignores the cookie in any other build', async () => {
    vi.stubEnv('NEXT_PUBLIC_E2E', '');
    mocks.cookieValue.mockReturnValue('1');

    await expect(isOldDecisionPageRequested()).resolves.toBe(false);
    expect(mocks.cookieValue).not.toHaveBeenCalled();
  });
});
