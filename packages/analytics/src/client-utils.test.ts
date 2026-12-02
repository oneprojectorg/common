import { afterEach, describe, expect, it, vi } from 'vitest';

import { areFeatureFlagsForcedOn } from './client-utils';

describe('areFeatureFlagsForcedOn', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('forces flags on in a development build', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_E2E', '');

    expect(areFeatureFlagsForcedOn()).toBe(true);
  });

  it('forces flags on in an end-to-end run', () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('NEXT_PUBLIC_E2E', 'true');

    expect(areFeatureFlagsForcedOn()).toBe(true);
  });

  it('lets PostHog decide in a deployed build', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_E2E', '');

    expect(areFeatureFlagsForcedOn()).toBe(false);
  });
});
