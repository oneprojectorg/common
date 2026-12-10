import { describe, expect, it } from 'vitest';

import { allowsAnonymousParticipation } from './instance';

describe('allowsAnonymousParticipation', () => {
  it('is on when the admin turned it on', () => {
    expect(
      allowsAnonymousParticipation({
        config: { allowAnonymousParticipation: true },
      }),
    ).toBe(true);
  });

  it('is off when the admin turned it off', () => {
    expect(
      allowsAnonymousParticipation({
        config: { allowAnonymousParticipation: false },
      }),
    ).toBe(false);
  });

  it('is off for a process that never set it', () => {
    expect(allowsAnonymousParticipation({ config: {} })).toBe(false);
    expect(allowsAnonymousParticipation({})).toBe(false);
    expect(allowsAnonymousParticipation(null)).toBe(false);
  });

  it('reads stored data of the wrong shape as off', () => {
    expect(allowsAnonymousParticipation('allowed')).toBe(false);
    expect(allowsAnonymousParticipation({ config: 'allowed' })).toBe(false);
    expect(
      allowsAnonymousParticipation({
        config: { allowAnonymousParticipation: 'true' },
      }),
    ).toBe(false);
  });
});
