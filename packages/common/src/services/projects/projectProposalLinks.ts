import { type TransactionType, db } from '@op/db/client';
import { projectProposals } from '@op/db/schema';
import { randomUUID } from 'node:crypto';

import { type Project, projectReadShape } from './projectRead';
import { parseProjectStatus } from './projectStatus';

/** A proposal that a project was made from, as the project page links it. */
export type ProjectProposal = {
  id: string;
  /** The proposal's profile, which its page is addressed by. */
  profileId: string;
  title: string;
};

/** A project that a proposal is in. */
export type ProposalProject = {
  proposalId: string;
  projectId: string;
  slug: string;
  name: string;
  status: Project['status'];
  onHold: Project['onHold'];
};

/**
 * Links a new project to the proposals it was made from, inside the caller's
 * transaction, in the order of `proposalIds`.
 */
export const insertProjectProposalLinks = async ({
  tx,
  projectId,
  processInstanceId,
  proposalIds,
  createdByProfileId,
}: {
  tx: TransactionType;
  projectId: string;
  processInstanceId: string;
  proposalIds: string[];
  createdByProfileId?: string;
}): Promise<void> => {
  // The links share one `created_at`, so ids that sort in the given order
  // keep that order when a read sorts by `created_at`, then `id`.
  const linkIds = proposalIds.map(() => randomUUID()).sort();

  await tx.insert(projectProposals).values(
    proposalIds.map((proposalId, index) => ({
      id: linkIds[index],
      projectId,
      processInstanceId,
      proposalId,
      createdByProfileId,
    })),
  );
};

/**
 * The live projects of these proposals of one process, by proposal id and
 * then newest project first. A proposal can be in several projects.
 */
export const getProposalProjects = async ({
  processInstanceId,
  proposalIds,
}: {
  processInstanceId: string;
  proposalIds: string[];
}): Promise<ProposalProject[]> => {
  if (proposalIds.length === 0) {
    return [];
  }

  const links = await db.query.projectProposals.findMany({
    where: {
      processInstanceId,
      proposalId: { in: proposalIds },
      deletedAt: { isNull: true },
    },
    columns: { proposalId: true, projectId: true },
    with: {
      project: {
        columns: {},
        with: { profile: { columns: { slug: true, name: true } } },
        extras: {
          status: projectReadShape.extras.status,
          onHold: projectReadShape.extras.onHold,
        },
      },
    },
    orderBy: { proposalId: 'asc', createdAt: 'desc', id: 'asc' },
  });

  return links.map(({ proposalId, projectId, project }) => ({
    proposalId,
    projectId,
    slug: project.profile.slug,
    name: project.profile.name,
    status: parseProjectStatus(project.status),
    onHold: project.onHold,
  }));
};

/** The proposals a project was made from, in the order they were linked. */
export const getProjectProposals = async ({
  projectId,
}: {
  projectId: string;
}): Promise<ProjectProposal[]> => {
  const links = await db.query.projectProposals.findMany({
    where: { projectId, deletedAt: { isNull: true } },
    columns: {},
    with: {
      proposal: {
        columns: { id: true, profileId: true },
        with: { profile: { columns: { name: true } } },
      },
    },
    orderBy: { createdAt: 'asc', id: 'asc' },
  });

  return links.map(({ proposal }) => ({
    id: proposal.id,
    profileId: proposal.profileId,
    title: proposal.profile.name,
  }));
};
