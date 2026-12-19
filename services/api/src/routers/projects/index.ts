import { mergeRouters } from '../../trpcFactory';
import { acceptProjectStewardshipsRouter } from './acceptStewardships';
import { addProjectStewardsRouter } from './addStewards';
import { createProjectRouter } from './create';
import { deleteProjectRouter } from './delete';
import { getProjectRouter } from './get';
import { listProjectsRouter } from './list';
import { listProjectHistoryRouter } from './listHistory';
import { listProjectStatusUpdatesRouter } from './listStatusUpdates';
import { removeProjectStewardsRouter } from './removeStewards';
import { restoreProjectRouter } from './restore';
import { setProjectStatusRouter } from './setStatus';
import { updateProjectRouter } from './update';

export const projectsRouter = mergeRouters(
  createProjectRouter,
  getProjectRouter,
  listProjectsRouter,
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
