import {
  PAGE_LIMIT,
  PROJECT_STATUSES,
  type ProjectStatus,
} from '@op/common/client';
import { createLoader, parseAsStringLiteral } from 'nuqs/server';

/** Tabs with a backend. To enable a tab, add it here and give it its input below. */
export const BUILT_PROJECT_TABS = ['yours', 'all'] as const;

type BuiltProjectTab = (typeof BUILT_PROJECT_TABS)[number];

export const DEFAULT_PROJECT_TAB = 'yours' satisfies BuiltProjectTab;

export const projectsSearchParams = {
  tab: parseAsStringLiteral(BUILT_PROJECT_TABS).withDefault(
    DEFAULT_PROJECT_TAB,
  ),
  /** The status filter. Absent for every status. */
  status: parseAsStringLiteral(PROJECT_STATUSES),
};

export const loadProjectsSearchParams = createLoader(projectsSearchParams);

const PROJECTS_LIST_INPUTS = {
  yours: { limit: PAGE_LIMIT.md, stewardedByCallerOrganizations: true },
  all: { limit: PAGE_LIMIT.md },
} as const satisfies Record<BuiltProjectTab, object>;

/**
 * Input of `projects.list` that tells whether any project is archived. The
 * status filter offers Archived only then.
 */
export const ARCHIVED_PROJECTS_PROBE_INPUT = {
  limit: 1,
  statuses: ['archived'],
} as const satisfies { limit: number; statuses: ProjectStatus[] };

/** Input of `projects.list` for a tab and a status filter, shared by the server prefetch and the client query. */
export const getProjectsListInput = ({
  tab,
  status,
}: {
  tab: BuiltProjectTab;
  status: ProjectStatus | null;
}) => ({
  ...PROJECTS_LIST_INPUTS[tab],
  statuses: status ? [status] : undefined,
});
