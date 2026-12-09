import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getHasProcessTopBar } from './getHasProcessTopBar';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  isServerFeatureEnabled: vi.fn(),
  isOldDecisionPageRequested: vi.fn(),
}));

vi.mock('@/utils/getUser', () => ({ getUser: mocks.getUser }));
vi.mock('@op/common', () => ({
  isServerFeatureEnabled: mocks.isServerFeatureEnabled,
}));
vi.mock('./isOldDecisionPageRequested', () => ({
  isOldDecisionPageRequested: mocks.isOldDecisionPageRequested,
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => ({ value: '1' }) }),
}));

const member = { authUserId: 'auth-user-1', isAnonymous: false };

describe('getHasProcessTopBar', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.isOldDecisionPageRequested.mockResolvedValue(false);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('gives a signed-in viewer with the flag the process top bar', async () => {
    mocks.getUser.mockResolvedValue(member);
    mocks.isServerFeatureEnabled.mockResolvedValue(true);

    await expect(getHasProcessTopBar()).resolves.toBe(true);
    expect(mocks.isServerFeatureEnabled).toHaveBeenCalledWith({
      key: 'new_process_admin_enabled',
      distinctId: 'auth-user-1',
    });
  });

  it('keeps a signed-in viewer without the flag on the old header', async () => {
    mocks.getUser.mockResolvedValue(member);
    mocks.isServerFeatureEnabled.mockResolvedValue(false);

    await expect(getHasProcessTopBar()).resolves.toBe(false);
  });

  it('keeps a guest on the old header without asking for the flag', async () => {
    mocks.getUser.mockResolvedValue({ ...member, isAnonymous: true });
    mocks.isServerFeatureEnabled.mockResolvedValue(true);

    await expect(getHasProcessTopBar()).resolves.toBe(false);
    expect(mocks.isServerFeatureEnabled).not.toHaveBeenCalled();
  });

  it('keeps a logged-out viewer on the old header without asking for the flag', async () => {
    mocks.getUser.mockResolvedValue(null);
    mocks.isServerFeatureEnabled.mockResolvedValue(true);

    await expect(getHasProcessTopBar()).resolves.toBe(false);
    expect(mocks.isServerFeatureEnabled).not.toHaveBeenCalled();
  });

  it('keeps a viewer on the old header when an e2e spec asks for the old page', async () => {
    mocks.getUser.mockResolvedValue(member);
    mocks.isServerFeatureEnabled.mockResolvedValue(true);
    mocks.isOldDecisionPageRequested.mockResolvedValue(true);

    await expect(getHasProcessTopBar()).resolves.toBe(false);
  });

  it('gives the process top bar despite the cookie outside an e2e build', async () => {
    const actual = await vi.importActual<
      typeof import('./isOldDecisionPageRequested')
    >('./isOldDecisionPageRequested');
    mocks.isOldDecisionPageRequested.mockImplementation(
      actual.isOldDecisionPageRequested,
    );
    vi.stubEnv('NEXT_PUBLIC_E2E', 'false');
    mocks.getUser.mockResolvedValue(member);
    mocks.isServerFeatureEnabled.mockResolvedValue(true);

    await expect(getHasProcessTopBar()).resolves.toBe(true);
  });
});
