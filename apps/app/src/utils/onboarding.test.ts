import type { CommonUser } from '@op/api/encoders';
import { describe, expect, it } from 'vitest';

import { getOnboardedExit } from './onboarding';

const makeUser = (overrides: Partial<CommonUser>): CommonUser => ({
  id: 'u1',
  authUserId: 'auth1',
  name: null,
  email: null,
  lastOrgId: null,
  profileId: null,
  currentProfileId: null,
  tos: null,
  privacy: null,
  createdAt: new Date().toISOString(),
  locale: null,
  isAnonymous: false,
  isNetworkMember: false,
  ...overrides,
});

describe('getOnboardedExit', () => {
  const onboarded = makeUser({ onboardedAt: new Date().toISOString() });

  it('returns an onboarded account to its destination', () => {
    expect(getOnboardedExit(onboarded, '/en/decisions/columbus?enrol=1')).toBe(
      '/en/decisions/columbus?enrol=1',
    );
  });

  it('keeps an onboarded account on /start without a safe destination', () => {
    expect(getOnboardedExit(onboarded, null)).toBe(null);
    expect(getOnboardedExit(onboarded, '//evil.example')).toBe(null);
  });

  it('keeps an account that has not onboarded on /start', () => {
    expect(getOnboardedExit(makeUser({}), '/en/decisions/columbus')).toBe(null);
    expect(getOnboardedExit(null, '/en/decisions/columbus')).toBe(null);
  });
});
