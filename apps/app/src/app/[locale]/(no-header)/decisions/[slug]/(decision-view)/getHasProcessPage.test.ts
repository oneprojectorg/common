import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getHasProcessPage } from './getHasProcessPage';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  isOldDecisionPageRequested: vi.fn(),
}));

vi.mock('@/utils/getUser', () => ({ getUser: mocks.getUser }));
vi.mock('./isOldDecisionPageRequested', () => ({
  isOldDecisionPageRequested: mocks.isOldDecisionPageRequested,
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => ({ value: '1' }) }),
}));

const member = { authUserId: 'auth-user-1', isAnonymous: false };

describe('getHasProcessPage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.isOldDecisionPageRequested.mockResolvedValue(false);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('gives a signed-in viewer the process page', async () => {
    mocks.getUser.mockResolvedValue(member);

    await expect(getHasProcessPage()).resolves.toBe(true);
  });

  it('keeps a guest on the old page', async () => {
    mocks.getUser.mockResolvedValue({ ...member, isAnonymous: true });

    await expect(getHasProcessPage()).resolves.toBe(false);
  });

  it('keeps a logged-out viewer on the old page', async () => {
    mocks.getUser.mockResolvedValue(null);

    await expect(getHasProcessPage()).resolves.toBe(false);
  });

  it('keeps a viewer on the old page when an e2e spec asks for the old page', async () => {
    mocks.getUser.mockResolvedValue(member);
    mocks.isOldDecisionPageRequested.mockResolvedValue(true);

    await expect(getHasProcessPage()).resolves.toBe(false);
  });

  it('gives the process page despite the cookie outside an e2e build', async () => {
    const actual = await vi.importActual<
      typeof import('./isOldDecisionPageRequested')
    >('./isOldDecisionPageRequested');
    mocks.isOldDecisionPageRequested.mockImplementation(
      actual.isOldDecisionPageRequested,
    );
    vi.stubEnv('NEXT_PUBLIC_E2E', 'false');
    mocks.getUser.mockResolvedValue(member);

    await expect(getHasProcessPage()).resolves.toBe(true);
  });
});
