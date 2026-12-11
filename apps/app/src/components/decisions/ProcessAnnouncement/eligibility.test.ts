import type { CommonUser } from '@op/api/encoders';
import { describe, expect, it } from 'vitest';

import { isInLineForProcessAnnouncement } from './eligibility';

const ACCEPTED = '2026-08-01T00:00:00.000Z';

const makeUser = (overrides: Partial<CommonUser> = {}): CommonUser =>
  ({
    id: 'u1',
    authUserId: 'auth1',
    isAnonymous: false,
    tosAcceptedOn: ACCEPTED,
    privacyAcceptedOn: ACCEPTED,
    ...overrides,
  }) as CommonUser;

const eligible = {
  user: makeUser(),
  isAnnouncementEnabled: true,
  isWizardEnabled: true,
  isWelcome: false,
};

describe('isInLineForProcessAnnouncement', () => {
  it('includes a member with both flags', () => {
    expect(isInLineForProcessAnnouncement(eligible)).toBe(true);
  });

  it('excludes public visitors', () => {
    expect(
      isInLineForProcessAnnouncement({ ...eligible, user: undefined }),
    ).toBe(false);
    expect(isInLineForProcessAnnouncement({ ...eligible, user: null })).toBe(
      false,
    );
  });

  it('excludes anonymous sign-ins', () => {
    expect(
      isInLineForProcessAnnouncement({
        ...eligible,
        user: makeUser({ isAnonymous: true }),
      }),
    ).toBe(false);
  });

  it('excludes members without the announcement flag', () => {
    expect(
      isInLineForProcessAnnouncement({
        ...eligible,
        isAnnouncementEnabled: false,
      }),
    ).toBe(false);
  });

  it('excludes members without the wizard flag', () => {
    expect(
      isInLineForProcessAnnouncement({ ...eligible, isWizardEnabled: false }),
    ).toBe(false);
  });

  it('waits while the policy re-acceptance gate is up', () => {
    expect(
      isInLineForProcessAnnouncement({
        ...eligible,
        user: makeUser({ tosAcceptedOn: null }),
      }),
    ).toBe(false);
  });

  it('waits on the newly-joined welcome', () => {
    expect(
      isInLineForProcessAnnouncement({ ...eligible, isWelcome: true }),
    ).toBe(false);
  });
});
