import posthog from 'posthog-js';

import type { WizardScreen } from './flow';

export const trackProjectCreateStarted = () =>
  posthog.capture('project_create_started');

export const trackProjectCreateExited = ({ step }: { step: WizardScreen }) =>
  posthog.capture('project_create_exited', { step });

export const trackProjectCreateStewardAdded = ({
  stewardProfileId,
}: {
  stewardProfileId: string;
}) =>
  posthog.capture('project_create_steward_added', {
    steward_profile_id: stewardProfileId,
  });

export const trackProjectCreateStewardRemoved = ({
  stewardProfileId,
}: {
  stewardProfileId: string;
}) =>
  posthog.capture('project_create_steward_removed', {
    steward_profile_id: stewardProfileId,
  });
