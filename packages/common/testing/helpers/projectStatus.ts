import type { ProjectStatus, ProjectStatusKind } from '../../src/client';

/**
 * A status of the default phase list, `dropped` or `archived`, as the API
 * returns it.
 */
export const defaultProjectStatus = (id: ProjectStatusKind): ProjectStatus => ({
  id,
  label: null,
  kind: id,
  color: null,
});
