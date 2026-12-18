import { mergeRouters } from '../../trpcFactory';
import { createProjectRouter } from './create';
import { deleteProjectRouter } from './delete';
import { getProjectRouter } from './get';
import { listProjectsRouter } from './list';
import { updateProjectRouter } from './update';

export const projectsRouter = mergeRouters(
  createProjectRouter,
  getProjectRouter,
  listProjectsRouter,
  updateProjectRouter,
  deleteProjectRouter,
);
