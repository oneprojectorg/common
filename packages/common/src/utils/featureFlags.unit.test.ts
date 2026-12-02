import { beforeEach, describe, expect, it, vi } from 'vitest';

import { isServerFeatureEnabled } from './featureFlags';

const { getAllFlags, areFeatureFlagsForcedOn, cache, isRedisAvailable, error } =
  vi.hoisted(() => ({
    getAllFlags:
      vi.fn<(id: string) => Promise<Record<string, string | boolean>>>(),
    areFeatureFlagsForcedOn: vi.fn<() => boolean>(),
    cache: vi.fn<(typeof import('@op/cache'))['cache']>(),
    isRedisAvailable: vi.fn<() => boolean>(),
    error: vi.fn(),
  }));

vi.mock('@op/analytics', () => ({
  PostHogClient: () => ({ getAllFlags }),
}));

vi.mock('@op/analytics/client-utils', () => ({ areFeatureFlagsForcedOn }));

vi.mock('@op/cache', () => ({ cache, isRedisAvailable }));

vi.mock('@op/logging', () => ({
  logger: { error },
  // The real @op/cache records hit/miss counters through this meter.
  metrics: {
    getMeter: () => ({ createCounter: () => ({ add() {} }) }),
  },
}));

const params = { key: 'new_process_admin_enabled', distinctId: 'auth-1' };

describe('isServerFeatureEnabled', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    areFeatureFlagsForcedOn.mockReturnValue(false);
    isRedisAvailable.mockReturnValue(false);
    cache.mockImplementation(async ({ fetch }) => fetch());
  });

  it('is on without asking PostHog when flags are forced on', async () => {
    areFeatureFlagsForcedOn.mockReturnValue(true);

    await expect(isServerFeatureEnabled(params)).resolves.toBe(true);
    expect(getAllFlags).not.toHaveBeenCalled();
    expect(cache).not.toHaveBeenCalled();
  });

  it('is off without asking PostHog for an empty identity', async () => {
    await expect(
      isServerFeatureEnabled({ ...params, distinctId: '' }),
    ).resolves.toBe(false);
    expect(getAllFlags).not.toHaveBeenCalled();
    expect(cache).not.toHaveBeenCalled();
  });

  it('caches every flag for a user under one key, outside the L1, while Redis keeps the bound', async () => {
    isRedisAvailable.mockReturnValue(true);
    getAllFlags.mockResolvedValue({ [params.key]: true, other: false });

    await expect(isServerFeatureEnabled(params)).resolves.toBe(true);
    expect(getAllFlags).toHaveBeenCalledWith(params.distinctId);
    expect(cache).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'featureFlags',
        params: [params.distinctId],
        options: expect.objectContaining({ skipMemCache: true }),
      }),
    );
  });

  it('keeps the in-process copy while no ready Redis can keep the bound', async () => {
    isRedisAvailable.mockReturnValue(false);
    getAllFlags.mockResolvedValue({ [params.key]: true });

    await expect(isServerFeatureEnabled(params)).resolves.toBe(true);
    expect(cache).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({ skipMemCache: false }),
      }),
    );
  });

  it('answers a second read inside the TTL without asking PostHog when no Redis is configured', async () => {
    const realCache =
      await vi.importActual<typeof import('@op/cache')>('@op/cache');
    cache.mockImplementation(realCache.cache);
    getAllFlags.mockResolvedValue({ [params.key]: true });
    const localParams = { key: params.key, distinctId: 'auth-l1-ttl' };

    await expect(isServerFeatureEnabled(localParams)).resolves.toBe(true);
    await expect(isServerFeatureEnabled(localParams)).resolves.toBe(true);
    expect(getAllFlags).toHaveBeenCalledTimes(1);
  });

  it('does not cache an outage, so the next read asks PostHog again', async () => {
    const realCache =
      await vi.importActual<typeof import('@op/cache')>('@op/cache');
    cache.mockImplementation(realCache.cache);
    getAllFlags
      .mockResolvedValueOnce({})
      .mockResolvedValue({ [params.key]: true });
    const localParams = { key: params.key, distinctId: 'auth-outage' };

    await expect(isServerFeatureEnabled(localParams)).resolves.toBe(false);
    await expect(isServerFeatureEnabled(localParams)).resolves.toBe(true);
    expect(getAllFlags).toHaveBeenCalledTimes(2);
  });

  it('is off for a disabled flag', async () => {
    getAllFlags.mockResolvedValue({ [params.key]: false });

    await expect(isServerFeatureEnabled(params)).resolves.toBe(false);
  });

  it('is off for a flag PostHog does not know', async () => {
    getAllFlags.mockResolvedValue({ other: true });

    await expect(isServerFeatureEnabled(params)).resolves.toBe(false);
  });

  it('is on for a variant of a multivariate flag', async () => {
    getAllFlags.mockResolvedValue({ [params.key]: 'control' });

    await expect(isServerFeatureEnabled(params)).resolves.toBe(true);
  });

  it('is off when PostHog answers with nothing', async () => {
    getAllFlags.mockResolvedValue({});

    await expect(isServerFeatureEnabled(params)).resolves.toBe(false);
  });

  it('is off and logs when the lookup throws', async () => {
    const failure = new Error('no api key');
    getAllFlags.mockRejectedValue(failure);

    await expect(isServerFeatureEnabled(params)).resolves.toBe(false);
    expect(error).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ error: failure }),
    );
  });
});
