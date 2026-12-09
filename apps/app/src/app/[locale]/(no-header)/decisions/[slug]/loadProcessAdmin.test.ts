import { beforeEach, describe, expect, it, vi } from 'vitest';

import { loadProcessAdmin, loadProcessPage } from './loadProcessAdmin';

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

const loaders = [
  ['the process page', loadProcessPage],
  ['the phase editor', loadProcessAdmin],
] as const;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue(member);
  mocks.isServerFeatureEnabled.mockResolvedValue(true);
});

describe.each(loaders)('%s', (_, load) => {
  it('returns the decision for an admin with the flag on', async () => {
    const decision = decisionFor(admin);
    mocks.loadDecision.mockResolvedValue(decision);

    await expect(load('budget')).resolves.toBe(decision);
    expect(mocks.isServerFeatureEnabled).toHaveBeenCalledWith({
      key: 'new_process_admin_enabled',
      distinctId: 'auth-user-1',
    });
  });

  it('returns not found for an admin with the flag off', async () => {
    mocks.loadDecision.mockResolvedValue(decisionFor(admin));
    mocks.isServerFeatureEnabled.mockResolvedValue(false);

    await expect(load('budget')).rejects.toThrow('NOT_FOUND');
  });

  it('forbids a visitor without a session without reading the flag', async () => {
    mocks.getUser.mockResolvedValue(null);
    mocks.loadDecision.mockResolvedValue(decisionFor(admin));

    await expect(load('budget')).rejects.toThrow('FORBIDDEN');
    expect(mocks.isServerFeatureEnabled).not.toHaveBeenCalled();
  });

  it('forbids a guest without reading the flag', async () => {
    mocks.getUser.mockResolvedValue(guest);
    mocks.loadDecision.mockResolvedValue(decisionFor(reader));

    await expect(load('budget')).rejects.toThrow('FORBIDDEN');
    expect(mocks.isServerFeatureEnabled).not.toHaveBeenCalled();
  });

  it('passes a decision load failure through without reading the flag', async () => {
    const failure = new Error('DECISION_FORBIDDEN');
    mocks.loadDecision.mockRejectedValue(failure);

    await expect(load('budget')).rejects.toBe(failure);
    expect(mocks.isServerFeatureEnabled).not.toHaveBeenCalled();
  });
});

describe('the process page', () => {
  it('returns the decision for a reader who is not an admin', async () => {
    const decision = decisionFor(reader);
    mocks.loadDecision.mockResolvedValue(decision);

    await expect(loadProcessPage('budget')).resolves.toBe(decision);
  });

  it('returns not found for a reader with the flag off', async () => {
    mocks.loadDecision.mockResolvedValue(decisionFor(reader));
    mocks.isServerFeatureEnabled.mockResolvedValue(false);

    await expect(loadProcessPage('budget')).rejects.toThrow('NOT_FOUND');
  });
});

describe('the phase editor', () => {
  it.each([
    ['a reader who is not an admin', reader],
    ['a viewer without access', undefined],
  ])('forbids %s without reading the flag', async (__, access) => {
    mocks.loadDecision.mockResolvedValue(decisionFor(access));

    await expect(loadProcessAdmin('budget')).rejects.toThrow('FORBIDDEN');
    expect(mocks.isServerFeatureEnabled).not.toHaveBeenCalled();
  });
});
