import type { ProjectListOrder } from '@op/common/client';
import posthog from 'posthog-js';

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
