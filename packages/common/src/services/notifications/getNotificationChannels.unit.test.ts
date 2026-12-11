import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getNotificationChannels } from './getNotificationChannels';

const USER_A = '6f1c2d3e-0000-4000-8000-00000000000a';
const USER_B = '6f1c2d3e-0000-4000-8000-00000000000b';

describe('getNotificationChannels', () => {
  beforeEach(() => {
    vi.stubEnv('REALTIME_CHANNEL_SECRET', 'test-channel-secret');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('names the channel without the user id, so nobody else can derive it', () => {
    const [channel] = getNotificationChannels({ authUserIds: [USER_A] });

    expect(channel).toMatch(/^notifications:[0-9a-f]{32}$/);
    expect(channel).not.toContain(USER_A);
  });

  it('gives the bell and the writer the same name for the same user', () => {
    expect(getNotificationChannels({ authUserIds: [USER_A] })).toEqual(
      getNotificationChannels({ authUserIds: [USER_A] }),
    );
  });

  it('gives each user their own channel, once', () => {
    const channels = getNotificationChannels({
      authUserIds: [USER_A, USER_B, USER_A],
    });

    expect(channels).toHaveLength(2);
    expect(new Set(channels).size).toBe(2);
  });

  it('returns no channel when the secret is unset', () => {
    vi.stubEnv('REALTIME_CHANNEL_SECRET', '');

    expect(getNotificationChannels({ authUserIds: [USER_A] })).toEqual([]);
  });
});
