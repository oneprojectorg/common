import { db } from '@op/db/client';
import type { User } from '@op/supabase/lib';

import { getCurrentProfileId } from '../access';
import { insertProject } from './insertProject';
import {
  assertCanCreateProjectsFromProposals,
  assertProposalsConvertible,
} from './projectProposalAccess';
import { insertProjectProposalLinks } from './projectProposalLinks';
import type { Project } from './projectRead';
import type { CreateProjectFromProposalsInput } from './schemas';

/**
 * Makes one project from selected proposals of a decision process. The
 * organization that runs the process stewards it, accepted at once. A
 * proposal that is already a project throws a `ConflictError`.
 */
export const createProjectFromProposals = async ({
  data,
  user,
}: {
  data: CreateProjectFromProposalsInput;
  user: User;
}): Promise<Project> => {
  const { processInstanceId } = data;

  const { stewardProfileId } = await assertCanCreateProjectsFromProposals({
    user,
    processInstanceId,
  });

  const [proposals, createdByProfileId] = await Promise.all([
    assertProposalsConvertible({
      processInstanceId,
      proposalIds: data.proposalIds,
    }),
    getCurrentProfileId(user.id),
  ]);

  return db.transaction(async (tx) => {
    const project = await insertProject({
      tx,
      stewardProfileIds: [stewardProfileId],
      name: data.name,
      description: data.description,
      website: data.website,
      location: data.location,
      processInstanceId,
      createdByProfileId,
    });

    await insertProjectProposalLinks({
      tx,
      projectId: project.id,
      processInstanceId,
      proposalIds: proposals.map(({ id }) => id),
      createdByProfileId,
    });

    return project;
  });
};
