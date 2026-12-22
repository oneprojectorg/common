'use client';

import { getDecisionCommonProperties } from '@op/analytics/client-utils';
import { usePostHog } from 'posthog-js/react';
import { useMemo } from 'react';

/** What put the enrolment dialog on screen. */
export type VoterEnrolmentTrigger = 'bar' | 'auto' | 'url';

/** The screens of the enrolment dialog, in the order a new voter meets them. */
export type VoterEnrolmentStep = 'welcome' | 'code' | 'where' | 'success';

/**
 * Client-side enrolment events: the server tracks every write
 * (`voter_category_resolved`, `voter_enrolled`), so these cover only what it
 * cannot see. Never pass the address or the contact details.
 */
export const useVoterEnrolmentAnalytics = (instanceId: string) => {
  const posthog = usePostHog();

  return useMemo(() => {
    const capture = (event: string, props: Record<string, string>) => {
      posthog?.capture(
        event,
        getDecisionCommonProperties({
          decisionInstanceId: instanceId,
          additionalProps: props,
        }),
      );
    };

    return {
      opened: (trigger: VoterEnrolmentTrigger) =>
        capture('voter_enrolment_opened', { trigger }),
      dismissed: (step: VoterEnrolmentStep) =>
        capture('voter_enrolment_dismissed', { step }),
      stepViewed: (step: VoterEnrolmentStep) =>
        capture('voter_enrolment_step_viewed', { step }),
    };
  }, [posthog, instanceId]);
};
