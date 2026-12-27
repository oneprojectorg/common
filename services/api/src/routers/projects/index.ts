import { mergeRouters } from '../../trpcFactory';
import { acceptProjectStewardshipsRouter } from './acceptStewardships';
import { addProjectStewardsRouter } from './addStewards';
import { createProjectRouter } from './create';
import { createProjectFromProposalsRouter } from './createFromProposals';
import { deleteProjectRouter } from './delete';
import { getProjectRouter } from './get';
import { getProjectPhasesRouter } from './getPhases';
import { getProjectProposalPrefillRouter } from './getProposalPrefill';
import { getProjectStatusCountsRouter } from './getStatusCounts';
import { listProjectsRouter } from './list';
import { listProjectsByProposalsRouter } from './listByProposals';
import { listProjectFollowersRouter } from './listFollowers';
import { listProjectHistoryRouter } from './listHistory';
import { listProcessesWithUnconvertedProposalsRouter } from './listProcessesWithUnconvertedProposals';
import { listProjectStatusUpdatesRouter } from './listStatusUpdates';
import { listProjectStewardsRouter } from './listStewards';
import { listStewardshipAsksRouter } from './listStewardshipAsks';
import { listUnconvertedProposalsRouter } from './listUnconvertedProposals';
import { removeProjectStewardsRouter } from './removeStewards';
import { restoreProjectRouter } from './restore';
import { setProjectStatusRouter } from './setStatus';
import { setProjectUpdateCadenceRouter } from './setUpdateCadence';
import { updateProjectRouter } from './update';
import { updateProjectPhasesRouter } from './updatePhases';

export const projectsRouter = mergeRouters(
  createProjectRouter,
  createProjectFromProposalsRouter,
  getProjectRouter,
  getProjectProposalPrefillRouter,
  listProjectsRouter,
  listProjectsByProposalsRouter,
  listProjectStewardsRouter,
  listStewardshipAsksRouter,
  listProcessesWithUnconvertedProposalsRouter,
  listUnconvertedProposalsRouter,
  getProjectStatusCountsRouter,
  updateProjectRouter,
  deleteProjectRouter,
  addProjectStewardsRouter,
  acceptProjectStewardshipsRouter,
  removeProjectStewardsRouter,
  setProjectStatusRouter,
  setProjectUpdateCadenceRouter,
  restoreProjectRouter,
  listProjectStatusUpdatesRouter,
  listProjectHistoryRouter,
  listProjectFollowersRouter,
  getProjectPhasesRouter,
  updateProjectPhasesRouter,
);
