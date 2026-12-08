import posthog, { type Properties } from 'posthog-js';

/**
 * Records a request for early access to a feature and enrolls the user in the
 * PostHog early access feature that `featureKey` names. `ok` is false when
 * posthog did not queue the event.
 */
export function requestFeatureInterest({
  featureKey,
  comment,
  properties,
}: {
  featureKey: string;
  comment: string;
  /** Context for the event, e.g. `getDecisionCommonProperties(...)`. */
  properties: Properties;
}): { ok: boolean } {
  const captured = posthog.capture('feature_interest_requested', {
    ...properties,
    feature_key: featureKey,
    comment,
  });

  if (!captured) {
    return { ok: false };
  }

  posthog.updateEarlyAccessFeatureEnrollment(featureKey, true, 'concept');

  return { ok: true };
}
