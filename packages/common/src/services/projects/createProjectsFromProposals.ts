import { db } from '@op/db/client';
import type { User } from '@op/supabase/lib';

import { NotFoundError } from '../../utils';
import { getCurrentProfileId } from '../access';
import { getProjectProposalDefaults } from './getProjectProposalPrefill';
import { insertProject } from './insertProject';
import { insertStewardAsks } from './insertStewardAsks';
import {
  assertCanCreateProjectsFromProposals,
  assertProposalProjectStewards,
  assertProposalsConvertible,
} from './projectProposalAccess';
import { insertProjectProposalLinks } from './projectProposalLinks';
import { type Project, getProjectStewards } from './projectRead';
import { insertProjectFollowersFromProposals } from './proposalFollowers';
import type { CreateProjectsFromProposalsInput } from './schemas';

/**
 * Makes projects from selected proposals of one decision process, in one
 * transaction: when one fails, none is made. The organization that runs the
 * process stewards each, beside the organizations the caller lists; a listed
 * organization the caller may not create in is asked. Each project gets the
 * followers of its proposals. A detail the caller leaves out starts from the project's first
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
  const stewardsByProject = await assertProposalProjectStewards({
    user,
    stewardship,
    stewardProfileIds: data.stewardProfileIds,
    projectStewardProfileIds: data.projects.map(
      ({ stewardProfileIds }) => stewardProfileIds,
    ),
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
      const stewards = stewardsByProject[index];

      // Each entry has at least one proposal, so all three are present.
      if (!proposals || !projectDefaults || !stewards) {
        throw new NotFoundError('Proposal', input.proposalIds[0]);
      }

      const project = await insertProject({
        tx,
        stewardProfileIds: stewards.acceptedProfileIds,
        name: input.name ?? projectDefaults.name,
        description: input.description ?? projectDefaults.description,
        website: input.website,
        location:
          input.location === undefined
            ? projectDefaults.location
            : input.location,
        processInstanceId,
        createdByProfileId,
        updateCadence: data.updateCadence,
      });

      await insertStewardAsks({
        tx,
        profileId: project.profileId,
        stewardProfileIds: stewards.askedProfileIds,
        createdByProfileId,
        actorAuthUserId: user.id,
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

      projects.push(
        stewards.askedProfileIds.length > 0
          ? {
              ...project,
              stewards: await getProjectStewards({
                db: tx,
                profileId: project.profileId,
              }),
            }
          : project,
      );
    }

    return projects;
  });
};
