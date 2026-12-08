import posthog, { type Properties } from 'posthog-js';

const requestedFeatureKeys = new Set<string>();

/**
 * Records that the signed-in user asks for early access to a feature: a
 * `feature_interest_requested` event, then an enrollment in the PostHog early
 * access feature that `featureKey` names. `ok` is false when posthog did not
 * queue the event, so the caller must not confirm the request.
 */
export function requestFeatureInterest({
  featureKey,
  comment,
  userId,
  properties,
}: {
  featureKey: string;
  comment: string;
  /** The auth user id, the distinct id that `UserProvider` identifies with. */
  userId: string;
  /** Context for the event, e.g. `getDecisionCommonProperties(...)`. */
  properties: Properties;
}): { ok: boolean } {
  const captured = posthog.capture('feature_interest_requested', {
    ...properties,
    feature_key: featureKey,
    comment,
    user_id: userId,
  });

  if (!captured) {
    return { ok: false };
  }

  // Before the enrollment, which turns the flag on in this browser at once.
  requestedFeatureKeys.add(featureKey);
  posthog.updateEarlyAccessFeatureEnrollment(featureKey, true, 'concept');

  return { ok: true };
}

/**
 * Whether this page load sent an interest request for `featureKey`. After one,
 * posthog reads the feature's flag as on until it reloads the flags, so a gate
 * on that flag cannot trust it.
 */
export function hasRequestedFeatureInterest(featureKey: string): boolean {
  return requestedFeatureKeys.has(featureKey);
}
