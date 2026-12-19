import { type TransactionType, db, sql } from '@op/db/client';
import { projectProposals } from '@op/db/schema';

import { ConflictError } from '../../utils';

/** A proposal that a project was made from, as the project page links it. */
export type ProjectProposal = {
  id: string;
  /** The proposal's profile, which its page is addressed by. */
  profileId: string;
  title: string;
};

/** The project a proposal became. */
export type ProposalProject = {
  proposalId: string;
  projectId: string;
  slug: string;
  name: string;
};

/**
 * Links a new project to the proposals it was made from, inside the caller's
 * transaction. A proposal has at most one live link: when one of them already
 * has one, nothing is linked and the call throws, so the caller's
 * transaction rolls back.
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
  const linked = await tx
    .insert(projectProposals)
    .values(
      proposalIds.map((proposalId) => ({
        projectId,
        processInstanceId,
        proposalId,
        createdByProfileId,
      })),
    )
    // The partial unique index on live links; a concurrent create of the
    // same proposal waits for this one and then inserts nothing.
    .onConflictDoNothing({
      target: projectProposals.proposalId,
      where: sql`deleted_at IS NULL`,
    })
    .returning({ proposalId: projectProposals.proposalId });

  if (linked.length < proposalIds.length) {
    throw new ConflictError('A proposal is already a project');
  }
};

/** The live projects of these proposals of one process, by proposal id. */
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
      },
    },
    orderBy: { proposalId: 'asc' },
  });

  return links.map(({ proposalId, projectId, project }) => ({
    proposalId,
    projectId,
    slug: project.profile.slug,
    name: project.profile.name,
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
