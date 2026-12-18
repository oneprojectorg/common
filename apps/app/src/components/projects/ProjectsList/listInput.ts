import { PAGE_LIMIT } from '@op/common/client';

/** Input of `projects.list`, shared by the server prefetch and the client query. */
export const projectsListInput = { limit: PAGE_LIMIT.md };
