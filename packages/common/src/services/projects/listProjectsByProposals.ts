import { db } from '@op/db/client';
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
 * results. Gated like the results read. `canCreateProjects` tells the UI
 * whether to offer the create action; the create checks it again.
 */
export const listProjectsByProposals = async ({
  data,
  user,
}: {
  data: ListProjectsByProposalsInput;
  user: AccessUser;
}): Promise<{ items: ProposalProject[]; canCreateProjects: boolean }> => {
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

  const [items, canCreateProjects] = await Promise.all([
    getProposalProjects({ processInstanceId, proposalIds }),
    canCreateProjectsFromProposals({ user, processInstanceId }),
  ]);

  return { items, canCreateProjects };
};
