import { beforeEach, describe, expect, it, vi } from 'vitest';

import { loadProcessAdmin } from './loadProcessAdmin';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  loadDecision: vi.fn(),
  isServerFeatureEnabled: vi.fn(),
}));

vi.mock('@/utils/getUser', () => ({
  getUser: mocks.getUser,
}));
vi.mock('./(decision-view)/loadDecision', () => ({
  loadDecision: mocks.loadDecision,
}));
vi.mock('@op/common', () => ({
  isServerFeatureEnabled: mocks.isServerFeatureEnabled,
}));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('FORBIDDEN');
  },
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));

const member = { authUserId: 'auth-user-1', isAnonymous: false };
const guest = { authUserId: 'auth-guest-1', isAnonymous: true };

const decisionFor = (access?: { admin: boolean; read?: boolean }) => ({
  decisionProfile: { processInstance: { access } },
});
const admin = { admin: true, read: true };
const reader = { admin: false, read: true };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue(member);
  mocks.isServerFeatureEnabled.mockResolvedValue(true);
});

describe('the phase editor', () => {
  it('returns the decision for an admin with the flag on', async () => {
    const decision = decisionFor(admin);
    mocks.loadDecision.mockResolvedValue(decision);

    await expect(loadProcessAdmin('budget')).resolves.toBe(decision);
    expect(mocks.isServerFeatureEnabled).toHaveBeenCalledWith({
      key: 'new_process_admin_enabled',
      distinctId: 'auth-user-1',
    });
  });

  it('returns not found for an admin with the flag off', async () => {
    mocks.loadDecision.mockResolvedValue(decisionFor(admin));
    mocks.isServerFeatureEnabled.mockResolvedValue(false);

    await expect(loadProcessAdmin('budget')).rejects.toThrow('NOT_FOUND');
  });

  it('forbids a visitor without a session without reading the flag', async () => {
    mocks.getUser.mockResolvedValue(null);
    mocks.loadDecision.mockResolvedValue(decisionFor(admin));

    await expect(loadProcessAdmin('budget')).rejects.toThrow('FORBIDDEN');
    expect(mocks.isServerFeatureEnabled).not.toHaveBeenCalled();
  });

  it('forbids a guest without reading the flag', async () => {
    mocks.getUser.mockResolvedValue(guest);
    mocks.loadDecision.mockResolvedValue(decisionFor(reader));

    await expect(loadProcessAdmin('budget')).rejects.toThrow('FORBIDDEN');
    expect(mocks.isServerFeatureEnabled).not.toHaveBeenCalled();
  });

  it('passes a decision load failure through without reading the flag', async () => {
    const failure = new Error('DECISION_FORBIDDEN');
    mocks.loadDecision.mockRejectedValue(failure);

    await expect(loadProcessAdmin('budget')).rejects.toBe(failure);
    expect(mocks.isServerFeatureEnabled).not.toHaveBeenCalled();
  });

  it.each([
    ['a reader who is not an admin', reader],
    ['a viewer without access', undefined],
  ])('forbids %s without reading the flag', async (__, access) => {
    mocks.loadDecision.mockResolvedValue(decisionFor(access));

    await expect(loadProcessAdmin('budget')).rejects.toThrow('FORBIDDEN');
    expect(mocks.isServerFeatureEnabled).not.toHaveBeenCalled();
  });
});
