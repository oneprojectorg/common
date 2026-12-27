import posthog from 'posthog-js';

/** Where the update cadence picker was opened. */
export type UpdateCadenceSurface =
  | 'create_project'
  | 'bulk_create'
  | 'combine'
  | 'project_page';

/** The person opened the update cadence picker. */
export const trackUpdateCadencePickerOpened = ({
  surface,
  processInstanceId,
  projectId,
}: {
  surface: UpdateCadenceSurface;
  /** Omit for a project from scratch. */
  processInstanceId?: string;
  /** Omit before the project exists. */
  projectId?: string;
}) =>
  posthog.capture('project_update_cadence_picker_opened', {
    surface,
    process_instance_id: processInstanceId,
    project_id: projectId,
  });
