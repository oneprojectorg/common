import { count, db, sql } from '@op/db/client';
import { projects } from '@op/db/schema';

import type { AccessUser } from '../access';
import { resolveProjectFilter } from './listProjects';
import { isProjectUpdateOverdue } from './projectRead';
import { currentProjectStatus, projectIsOnHold } from './projectStatus';
import type { ProjectFilters } from './schemas';

type ProjectStatusCount = {
  /** The phase id, `dropped` or `archived`. */
  status: string;
  projectCount: number;
  /** How many of those projects are on hold in that phase. */
  onHoldProjectCount: number;
  /** How many of those projects are late with an update. */
  overdueProjectCount: number;
};

/**
 * How many projects that match the filters have each status, in one grouped
 * read. A status no project has is left out.
 */
export const getProjectStatusCounts = async ({
  user,
  ...filters
}: ProjectFilters & { user: AccessUser }): Promise<{
  items: ProjectStatusCount[];
}> => {
  const matchesFilters = await resolveProjectFilter({ user, filters });

  const items = await db
    .select({
      status: sql<string>`${currentProjectStatus({ profileId: projects.profileId, processInstanceId: projects.processInstanceId })} ->> 'id'`,
      projectCount: count(),
      onHoldProjectCount: sql<number>`(count(*) filter (where ${projectIsOnHold(projects.profileId)}))::int`,
      overdueProjectCount: sql<number>`(count(*) filter (where ${isProjectUpdateOverdue(projects.nextUpdateDueOn)}))::int`,
    })
    .from(projects)
    .where(matchesFilters(projects))
    .groupBy(sql`1`);

  return { items };
};
