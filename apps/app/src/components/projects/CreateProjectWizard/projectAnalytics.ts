import posthog from 'posthog-js';

import type { WizardScreen } from './flow';

export const trackProjectCreateStarted = () =>
  posthog.capture('project_create_started');

export const trackProjectCreateExited = ({ step }: { step: WizardScreen }) =>
  posthog.capture('project_create_exited', { step });

export const trackProjectCreateStewardChanged = ({
  stewardProfileId,
}: {
  stewardProfileId: string;
}) =>
  posthog.capture('project_create_steward_changed', {
    steward_profile_id: stewardProfileId,
  });
