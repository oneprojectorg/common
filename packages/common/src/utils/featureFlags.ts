import { PostHogClient } from '@op/analytics';
import { areFeatureFlagsForcedOn } from '@op/analytics/client-utils';
import { cache, isRedisAvailable } from '@op/cache';
import { logger } from '@op/logging';

const TTL = 60 * 1000;

type Flags = Record<string, string | boolean>;

/**
 * Agrees with `useFeatureFlag` only for person or cohort targeting: the browser
 * identifies a user only after tracking consent.
 *
 * One PostHog request per user per {@link TTL} answers every flag. posthog-node
 * reports an outage as an empty map, so every flag reads as off while the
 * outage lasts; the empty map is never cached.
 */
export const isServerFeatureEnabled = async ({
  key,
  distinctId,
}: {
  key: string;
  distinctId: string;
}): Promise<boolean> => {
  if (areFeatureFlagsForcedOn()) {
    return true;
  }

  // `cache()` drops a falsy param, so every caller would share one entry.
  if (!distinctId) {
    return false;
  }

  const flags = await cache({
    type: 'featureFlags',
    params: [distinctId],
    fetch: () => readFlags(distinctId),
    options: {
      ttl: TTL,
      // The L1 copy of a Redis hit restarts the clock, so a ready Redis keeps
      // the bound alone. Without one, the L1 is the only cache, and skipping
      // it would ask PostHog on every read.
      skipMemCache: isRedisAvailable(),
      skipCacheWrite: (result) => Object.keys(result).length === 0,
    },
  });

  // A variant string counts as on, as posthog-node's `isFeatureEnabled` treats it.
  return Boolean(flags[key]);
};

const readFlags = async (distinctId: string): Promise<Flags> => {
  try {
    return await PostHogClient().getAllFlags(distinctId);
  } catch (error) {
    // posthog-node swallows request errors; this is a missing API key or a bug.
    logger.error('Feature flag lookup failed', { error });
    return {};
  }
};
