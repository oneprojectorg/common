import posthog from 'posthog-js';

import type { StewardAddOrigin } from './ProjectStewardsField';
import type { ProjectSource, WizardScreen } from './flow';

export const trackProjectCreateStarted = ({
  source,
  processInstanceId,
}: {
  /** `proposal` when the wizard opened on a selected proposal. */
  source: ProjectSource;
  processInstanceId?: string;
}) =>
  posthog.capture('project_create_started', {
    source,
    process_instance_id: processInstanceId,
  });

export const trackProjectCreateExited = ({ step }: { step: WizardScreen }) =>
  posthog.capture('project_create_exited', { step });

export const trackProjectCreateStewardAdded = ({
  stewardProfileId,
  origin,
}: {
  stewardProfileId: string;
  origin: StewardAddOrigin;
}) =>
  posthog.capture('project_create_steward_added', {
    steward_profile_id: stewardProfileId,
    is_suggestion: origin === 'suggestion',
  });

export const trackProjectCreateStewardRemoved = ({
  stewardProfileId,
}: {
  stewardProfileId: string;
}) =>
  posthog.capture('project_create_steward_removed', {
    steward_profile_id: stewardProfileId,
  });

export const trackProjectCreateDetailsOpened = ({
  processInstanceId,
}: {
  processInstanceId?: string;
}) =>
  posthog.capture('project_create_details_opened', {
    process_instance_id: processInstanceId,
  });
