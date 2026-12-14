import { beforeEach, describe, expect, it, vi } from 'vitest';

import { loadProcessAdmin } from './loadProcessAdmin';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  loadDecision: vi.fn(),
}));

vi.mock('@/utils/getUser', () => ({
  getUser: mocks.getUser,
}));
vi.mock('./(decision-view)/loadDecision', () => ({
  loadDecision: mocks.loadDecision,
}));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('FORBIDDEN');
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
});

describe('the phase editor', () => {
  it('returns the decision for an admin', async () => {
    const decision = decisionFor(admin);
    mocks.loadDecision.mockResolvedValue(decision);

    await expect(loadProcessAdmin('budget')).resolves.toBe(decision);
  });

  it('forbids a visitor without a session', async () => {
    mocks.getUser.mockResolvedValue(null);
    mocks.loadDecision.mockResolvedValue(decisionFor(admin));

    await expect(loadProcessAdmin('budget')).rejects.toThrow('FORBIDDEN');
  });

  it('forbids a guest', async () => {
    mocks.getUser.mockResolvedValue(guest);
    mocks.loadDecision.mockResolvedValue(decisionFor(reader));

    await expect(loadProcessAdmin('budget')).rejects.toThrow('FORBIDDEN');
  });

  it('passes a decision load failure through', async () => {
    const failure = new Error('DECISION_FORBIDDEN');
    mocks.loadDecision.mockRejectedValue(failure);

    await expect(loadProcessAdmin('budget')).rejects.toBe(failure);
  });

  it.each([
    ['a reader who is not an admin', reader],
    ['a viewer without access', undefined],
  ])('forbids %s', async (__, access) => {
    mocks.loadDecision.mockResolvedValue(decisionFor(access));

    await expect(loadProcessAdmin('budget')).rejects.toThrow('FORBIDDEN');
  });
});
