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
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-pathname': PHASE_PATH }),
}));

const PHASE_PATH = '/en/decisions/budget/phase/review';

const member = { isAnonymous: false };
const guest = { isAnonymous: true };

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

  it('sends a visitor without a session to login', async () => {
    mocks.getUser.mockResolvedValue(null);
    mocks.loadDecision.mockResolvedValue(decisionFor(admin));

    await expect(loadProcessAdmin('budget')).rejects.toThrow(
      new Error(`REDIRECT /login?redirect=${encodeURIComponent(PHASE_PATH)}`),
    );
  });

  it('sends a guest to login in link mode', async () => {
    mocks.getUser.mockResolvedValue(guest);
    mocks.loadDecision.mockResolvedValue(decisionFor(reader));

    await expect(loadProcessAdmin('budget')).rejects.toThrow(
      new Error(
        `REDIRECT /login?link=1&redirect=${encodeURIComponent(PHASE_PATH)}`,
      ),
    );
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
