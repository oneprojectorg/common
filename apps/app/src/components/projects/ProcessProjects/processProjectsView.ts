import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';

import { RESULTS_TAB_PARAM } from '@/components/decisions/DecisionResultsTabs';

export const PROCESS_PROJECTS_TAB = 'projects';

export const PROCESS_PROJECTS_VIEWS = ['list', 'map'] as const;

export type ProcessProjectsView = (typeof PROCESS_PROJECTS_VIEWS)[number];

/**
 * The query parameters of the Projects tab: its view, and the project the map
 * has in focus. Apart from the proposal lists' `view`, which the same results
 * page reads.
 */
const PROCESS_PROJECTS_PARAMS = {
  view: 'projectsView',
  project: 'project',
} as const;

/** The Projects tab's view and focused project, kept in the URL so a link can open them. */
export const useProcessProjectsView = () => {
  const [{ view, project }, setParams] = useQueryStates(
    {
      view: parseAsStringLiteral(PROCESS_PROJECTS_VIEWS).withDefault('list'),
      project: parseAsString,
    },
    { urlKeys: PROCESS_PROJECTS_PARAMS },
  );

  return {
    view,
    /** The slug of the project in focus on the map. Null for none. */
    focusedProjectSlug: project,
    setView: (nextView: ProcessProjectsView) =>
      void setParams({
        view: nextView === 'list' ? null : nextView,
        project: null,
      }),
    setFocusedProjectSlug: (slug: string | null) =>
      void setParams({ project: slug }),
  };
};

/** The Projects tab of a process in map view, with one project in focus. */
export const getProcessProjectsMapPath = ({
  processSlug,
  projectSlug,
}: {
  processSlug: string;
  projectSlug: string;
}) =>
  `/decisions/${processSlug}/current?${new URLSearchParams({
    [RESULTS_TAB_PARAM]: PROCESS_PROJECTS_TAB,
    [PROCESS_PROJECTS_PARAMS.view]: 'map',
    [PROCESS_PROJECTS_PARAMS.project]: projectSlug,
  }).toString()}`;
