import type { ProjectListOrder } from '@op/common/client';
import posthog from 'posthog-js';

import type { ProcessProjectsView } from './processProjectsView';

/** The steward filter of a process's Projects tab changed. Null clears it. */
export const trackProcessProjectsFiltered = ({
  processInstanceId,
  stewardProfileId,
}: {
  processInstanceId: string;
  stewardProfileId: string | null;
}) =>
  posthog.capture('process_projects_filtered', {
    process_instance_id: processInstanceId,
    filter: 'steward',
    steward_profile_id: stewardProfileId,
  });

export const trackProcessProjectsSorted = ({
  processInstanceId,
  orderBy,
}: {
  processInstanceId: string;
  orderBy: ProjectListOrder;
}) =>
  posthog.capture('process_projects_sorted', {
    process_instance_id: processInstanceId,
    order_by: orderBy,
  });

/** The Change stewards dialog opened from a row of a process's Projects tab. */
export const trackProcessProjectStewardsOpened = ({
  processInstanceId,
  projectId,
}: {
  processInstanceId: string;
  projectId: string;
}) =>
  posthog.capture('process_project_stewards_opened', {
    process_instance_id: processInstanceId,
    project_id: projectId,
  });

/** The Projects tab of a process switched between its list and its map. */
export const trackProcessProjectsViewChanged = ({
  processInstanceId,
  view,
}: {
  processInstanceId: string;
  view: ProcessProjectsView;
}) =>
  posthog.capture('process_projects_view_changed', {
    process_instance_id: processInstanceId,
    view,
  });

/** A project opened in the side panel of a process's Projects map. */
export const trackProcessProjectPanelOpened = ({
  processInstanceId,
  projectId,
}: {
  processInstanceId: string;
  projectId: string;
}) =>
  posthog.capture('process_project_panel_opened', {
    process_instance_id: processInstanceId,
    project_id: projectId,
  });
