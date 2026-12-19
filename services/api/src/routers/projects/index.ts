import { mergeRouters } from '../../trpcFactory';
import { acceptProjectStewardshipsRouter } from './acceptStewardships';
import { addProjectStewardsRouter } from './addStewards';
import { createProjectRouter } from './create';
import { createProjectFromProposalsRouter } from './createFromProposals';
import { deleteProjectRouter } from './delete';
import { getProjectRouter } from './get';
import { getProjectProposalPrefillRouter } from './getProposalPrefill';
import { listProjectsRouter } from './list';
import { listProjectsByProposalsRouter } from './listByProposals';
import { listProjectHistoryRouter } from './listHistory';
import { listProjectStatusUpdatesRouter } from './listStatusUpdates';
import { removeProjectStewardsRouter } from './removeStewards';
import { restoreProjectRouter } from './restore';
import { setProjectStatusRouter } from './setStatus';
import { updateProjectRouter } from './update';

export const projectsRouter = mergeRouters(
  createProjectRouter,
  createProjectFromProposalsRouter,
  getProjectRouter,
  getProjectProposalPrefillRouter,
  listProjectsRouter,
  listProjectsByProposalsRouter,
  updateProjectRouter,
  deleteProjectRouter,
  addProjectStewardsRouter,
  acceptProjectStewardshipsRouter,
  removeProjectStewardsRouter,
  setProjectStatusRouter,
  restoreProjectRouter,
  listProjectStatusUpdatesRouter,
  listProjectHistoryRouter,
);
