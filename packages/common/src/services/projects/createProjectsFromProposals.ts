import { db } from '@op/db/client';
import type { User } from '@op/supabase/lib';

import { NotFoundError } from '../../utils';
import { getCurrentProfileId } from '../access';
import { getProjectProposalDefaults } from './getProjectProposalPrefill';
import { insertProject } from './insertProject';
import {
  assertCanCreateProjectsFromProposals,
  assertProposalProjectStewardProfileIds,
  assertProposalsConvertible,
} from './projectProposalAccess';
import { insertProjectProposalLinks } from './projectProposalLinks';
import type { Project } from './projectRead';
import { insertProjectFollowersFromProposals } from './proposalFollowers';
import type { CreateProjectsFromProposalsInput } from './schemas';

/**
 * Makes projects from selected proposals of one decision process, in one
 * transaction: when one fails, none is made. The organization that runs the
 * process stewards each, or the organizations the caller picks when a person
 * runs it, accepted at once. Each project gets the followers of its
 * proposals. A detail the caller leaves out starts from the project's first
 * proposal.
 */
export const createProjectsFromProposals = async ({
  data,
  user,
}: {
  data: CreateProjectsFromProposalsInput;
  user: User;
}): Promise<Project[]> => {
  const { processInstanceId } = data;

  const stewardship = await assertCanCreateProjectsFromProposals({
    user,
    processInstanceId,
  });
  const stewardProfileIds = await assertProposalProjectStewardProfileIds({
    user,
    stewardship,
    stewardProfileIds: data.stewardProfileIds,
  });

  const [instance, createdByProfileId, proposalsByProject] = await Promise.all([
    db.query.processInstances.findFirst({
      where: { id: processInstanceId },
      columns: { instanceData: true, processId: true },
    }),
    getCurrentProfileId(user.id),
    Promise.all(
      data.projects.map(({ proposalIds }) =>
        assertProposalsConvertible({ processInstanceId, proposalIds }),
      ),
    ),
  ]);

  if (!instance) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  const defaults = await getProjectProposalDefaults({
    instance,
    proposals: proposalsByProject.flatMap((proposals) => proposals.slice(0, 1)),
  });

  return db.transaction(async (tx) => {
    const projects: Project[] = [];

    for (const [index, input] of data.projects.entries()) {
      const proposals = proposalsByProject[index];
      const projectDefaults = defaults[index];

      // Each entry has at least one proposal, so both are present.
      if (!proposals || !projectDefaults) {
        throw new NotFoundError('Proposal', input.proposalIds[0]);
      }

      const project = await insertProject({
        tx,
        stewardProfileIds,
        name: input.name ?? projectDefaults.name,
        description: input.description ?? projectDefaults.description,
        website: input.website,
        location:
          input.location === undefined
            ? projectDefaults.location
            : input.location,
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

      await insertProjectFollowersFromProposals({
        tx,
        projectProfileId: project.profileId,
        proposalProfileIds: proposals.map(({ profileId }) => profileId),
      });

      projects.push(project);
    }

    return projects;
  });
};
