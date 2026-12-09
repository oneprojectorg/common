import { beforeEach, describe, expect, it, vi } from 'vitest';

import EditDecisionPage from './page';

const mocks = vi.hoisted(() => ({
  getDecisionBySlug: vi.fn(),
  getUser: vi.fn(),
  isServerFeatureEnabled: vi.fn(),
  isOldDecisionPageRequested: vi.fn(),
  redirect: vi.fn(),
}));

vi.mock('@op/api/serverClient', () => ({
  createClient: async () => ({
    decision: { getDecisionBySlug: mocks.getDecisionBySlug },
  }),
}));
vi.mock('@/utils/getUser', () => ({ getUser: mocks.getUser }));
vi.mock('@op/common', () => ({
  isServerFeatureEnabled: mocks.isServerFeatureEnabled,
}));
vi.mock('../(decision-view)/isOldDecisionPageRequested', () => ({
  isOldDecisionPageRequested: mocks.isOldDecisionPageRequested,
}));
vi.mock('@/lib/i18n', () => ({
  getTranslations: vi.fn(),
  redirect: (args: unknown) => {
    mocks.redirect(args);
    throw new Error('REDIRECT');
  },
}));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('FORBIDDEN');
  },
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));

const decisionFor = (admin: boolean) => ({
  id: 'decision-profile-1',
  name: 'Community Fund',
  processInstance: {
    id: 'instance-1',
    status: 'draft',
    access: { admin, read: true },
    instanceData: { phases: [] },
  },
});

const openEditor = () =>
  EditDecisionPage({
    params: Promise.resolve({ slug: 'community-fund', locale: 'es' }),
  });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({
    authUserId: 'auth-user-1',
    isAnonymous: false,
  });
  mocks.isServerFeatureEnabled.mockResolvedValue(true);
  mocks.isOldDecisionPageRequested.mockResolvedValue(false);
});

describe('the process editor at /edit', () => {
  it('sends an admin with the new process admin to the process page', async () => {
    mocks.getDecisionBySlug.mockResolvedValue(decisionFor(true));

    await expect(openEditor()).rejects.toThrow('REDIRECT');
    expect(mocks.redirect).toHaveBeenCalledWith({
      href: '/decisions/community-fund',
      locale: 'es',
    });
  });

  it('keeps the editor for an admin without the new process admin', async () => {
    mocks.getDecisionBySlug.mockResolvedValue(decisionFor(true));
    mocks.isServerFeatureEnabled.mockResolvedValue(false);

    await expect(openEditor()).resolves.toBeTruthy();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it('refuses a non-admin without reading the flag', async () => {
    mocks.getDecisionBySlug.mockResolvedValue(decisionFor(false));

    await expect(openEditor()).rejects.toThrow('FORBIDDEN');
    expect(mocks.redirect).not.toHaveBeenCalled();
    expect(mocks.isServerFeatureEnabled).not.toHaveBeenCalled();
  });

  it('keeps the editor when an e2e spec asks for the old pages', async () => {
    mocks.getDecisionBySlug.mockResolvedValue(decisionFor(true));
    mocks.isOldDecisionPageRequested.mockResolvedValue(true);

    await expect(openEditor()).resolves.toBeTruthy();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});
