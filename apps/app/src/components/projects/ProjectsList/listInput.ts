import {
  PAGE_LIMIT,
  PROJECT_STATUS_KINDS,
  type ProjectStatusKind,
} from '@op/common/client';
import { createLoader, parseAsStringLiteral } from 'nuqs/server';

/** The tabs of the Projects list, in order. */
export const PROJECT_TABS = ['yours', 'following', 'all'] as const;

export type ProjectTab = (typeof PROJECT_TABS)[number];

export const DEFAULT_PROJECT_TAB = 'yours' satisfies ProjectTab;

export const projectsSearchParams = {
  tab: parseAsStringLiteral(PROJECT_TABS).withDefault(DEFAULT_PROJECT_TAB),
  /** The status filter, by kind, since each process names its own phases. Absent for every status. */
  status: parseAsStringLiteral(PROJECT_STATUS_KINDS),
};

export const loadProjectsSearchParams = createLoader(projectsSearchParams);

const PROJECTS_LIST_INPUTS = {
  yours: { limit: PAGE_LIMIT.md, stewardedByCallerOrganizations: true },
  following: { limit: PAGE_LIMIT.md, followedByCaller: true },
  all: { limit: PAGE_LIMIT.md },
} as const satisfies Record<ProjectTab, object>;

/**
 * Input of `projects.list` that tells whether any project is archived. The
 * status filter offers Archived only then.
 */
export const ARCHIVED_PROJECTS_PROBE_INPUT = {
  limit: 1,
  statusKinds: ['archived'],
} as const satisfies { limit: number; statusKinds: ProjectStatusKind[] };

/** Input of `projects.list` for a tab and a status filter, shared by the server prefetch and the client query. */
export const getProjectsListInput = ({
  tab,
  status,
}: {
  tab: ProjectTab;
  status: ProjectStatusKind | null;
}) => ({
  ...PROJECTS_LIST_INPUTS[tab],
  statusKinds: status ? [status] : undefined,
});
