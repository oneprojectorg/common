'use client';

import { getDecisionCommonProperties } from '@op/analytics/client-utils';
import { usePostHog } from 'posthog-js/react';
import { useMemo } from 'react';

export type VoterEnrolmentTrigger = 'bar' | 'auto' | 'url';

export type EnrolmentScreen = 'welcome' | 'code' | 'where' | 'success';

// Only what the server cannot see: it tracks every write. Never pass the
// address or contact details.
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
      dismissed: (step: EnrolmentScreen) =>
        capture('voter_enrolment_dismissed', { step }),
      stepViewed: (step: EnrolmentScreen) =>
        capture('voter_enrolment_step_viewed', { step }),
    };
  }, [posthog, instanceId]);
};
