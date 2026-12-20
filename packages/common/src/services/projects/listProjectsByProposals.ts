import { count, db, eq, sql } from '@op/db/client';
import { projects } from '@op/db/schema';
import { permission } from 'access-zones';

import { NotFoundError } from '../../utils';
import { type AccessUser, assertInstanceProfileAccess } from '../access';
import { canCreateProjectsFromProposals } from './projectProposalAccess';
import {
  type ProposalProject,
  getProposalProjects,
} from './projectProposalLinks';
import { projectIsOnHold } from './projectStatus';
import type { ListProjectsByProposalsInput } from './schemas';

/**
 * The projects that proposals of one process became, for a page of its
 * results, and how many projects the process has. Gated like the results
 * read. `canCreateProjects` tells the UI whether to offer the create action;
 * the create checks it again.
 */
export const listProjectsByProposals = async ({
  data,
  user,
}: {
  data: ListProjectsByProposalsInput;
  user: AccessUser;
}): Promise<{
  items: ProposalProject[];
  canCreateProjects: boolean;
  processProjectCount: number;
  processOnHoldProjectCount: number;
}> => {
  const { processInstanceId, proposalIds } = data;

  const instance = await db.query.processInstances.findFirst({
    where: { id: processInstanceId },
    columns: { profileId: true, ownerProfileId: true },
  });

  if (!instance) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  await assertInstanceProfileAccess({
    user,
    instance,
    profilePermissions: { decisions: permission.READ },
    orgFallbackPermissions: { decisions: permission.READ },
  });

  const [items, canCreateProjects, projectCounts] = await Promise.all([
    getProposalProjects({ processInstanceId, proposalIds }),
    canCreateProjectsFromProposals({ user, processInstanceId }),
    getProcessProjectCounts({ processInstanceId }),
  ]);

  return { items, canCreateProjects, ...projectCounts };
};

const getProcessProjectCounts = async ({
  processInstanceId,
}: {
  processInstanceId: string;
}): Promise<{
  processProjectCount: number;
  processOnHoldProjectCount: number;
}> => {
  const [row] = await db
    .select({
      processProjectCount: count(),
      processOnHoldProjectCount: sql<number>`(count(*) filter (where ${projectIsOnHold(projects.profileId)}))::int`,
    })
    .from(projects)
    .where(eq(projects.processInstanceId, processInstanceId));

  return {
    processProjectCount: row?.processProjectCount ?? 0,
    processOnHoldProjectCount: row?.processOnHoldProjectCount ?? 0,
  };
};
