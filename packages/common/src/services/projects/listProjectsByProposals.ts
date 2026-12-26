import { count, db, eq } from '@op/db/client';
import { projects } from '@op/db/schema';
import { permission } from 'access-zones';

import { NotFoundError } from '../../utils';
import { type AccessUser, assertInstanceProfileAccess } from '../access';
import { canCreateProjectsFromProposals } from './projectProposalAccess';
import {
  type ProposalProject,
  getProposalProjects,
} from './projectProposalLinks';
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

  const [items, canCreateProjects, processProjectCount] = await Promise.all([
    getProposalProjects({ processInstanceId, proposalIds }),
    canCreateProjectsFromProposals({ user, processInstanceId }),
    getProcessProjectCount({ processInstanceId }),
  ]);

  return { items, canCreateProjects, processProjectCount };
};

const getProcessProjectCount = async ({
  processInstanceId,
}: {
  processInstanceId: string;
}): Promise<number> => {
  const [row] = await db
    .select({ processProjectCount: count() })
    .from(projects)
    .where(eq(projects.processInstanceId, processInstanceId));

  return row?.processProjectCount ?? 0;
};
