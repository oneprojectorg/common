import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getDecisionBySlug: vi.fn(),
  getUser: vi.fn(),
}));

vi.mock('@op/common', () => ({
  CommonError: class CommonError extends Error {},
}));
vi.mock('@op/api/serverClient', () => ({
  createClient: async () => ({
    decision: { getDecisionBySlug: mocks.getDecisionBySlug },
  }),
}));
vi.mock('@/utils/getUser', () => ({ getUser: mocks.getUser }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-pathname': PATH }),
}));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('FORBIDDEN');
  },
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));

const PATH = '/en/decisions/budget/assignments';

const { loadReviewAssignmentsPage } =
  await import('./loadReviewAssignmentsPage');

const decisionWith = (admin: boolean) => ({
  processInstance: {
    id: 'instance-1',
    currentStateId: 'phase-1',
    access: { admin },
    owner: { slug: 'one-project' },
  },
});

beforeEach(() => {
  vi.resetAllMocks();
});

describe('loadReviewAssignmentsPage — a viewer who is not an admin', () => {
  it.each([
    [
      'a signed-out visitor',
      null,
      `/login?redirect=${encodeURIComponent(PATH)}`,
    ],
    [
      'an anonymous session',
      { isAnonymous: true },
      `/login?link=1&redirect=${encodeURIComponent(PATH)}`,
    ],
  ])('sends %s to login', async (_, user, href) => {
    mocks.getUser.mockResolvedValue(user);
    mocks.getDecisionBySlug.mockResolvedValue(decisionWith(false));

    await expect(loadReviewAssignmentsPage('budget')).rejects.toThrow(
      new Error(`REDIRECT ${href}`),
    );
  });

  it('shows a real account the no-access screen', async () => {
    mocks.getUser.mockResolvedValue({ isAnonymous: false });
    mocks.getDecisionBySlug.mockResolvedValue(decisionWith(false));

    await expect(loadReviewAssignmentsPage('budget')).rejects.toThrow(
      'FORBIDDEN',
    );
  });
});
