import {
  type TransactionType,
  and,
  asc,
  count,
  db,
  eq,
  isNotNull,
  isNull,
  min,
  sql,
} from '@op/db/client';
import {
  decisionProcessResultSelections,
  decisionProcessResults,
  decisionsVoteProposals,
  decisionsVoteSubmissions,
  type Profile,
  profiles,
  projectProposals,
  proposals,
} from '@op/db/schema';
import { randomUUID } from 'node:crypto';

import { isAnonymousAuthor } from '../decision/proposalAuthor';
import {
  type ProposalReadContext,
  isProposalReadable,
} from '../decision/proposalVisibility';
import { type Project, projectReadShape } from './projectRead';
import { parseProjectStatus } from './projectStatus';

/** The submitter of a proposal, as a project's origin names it. */
type ProjectProposalSubmitter = {
  id: string;
  name: string;
  slug: string;
  type: Profile['type'];
  /** An anonymous account is shown by name, with no link to its profile. */
  isAnonymous: boolean;
};

/** A proposal that a project was made from, as the project page links it. */
export type ProjectProposal = {
  id: string;
  /** The proposal's profile, which its page is addressed by. */
  profileId: string;
  title: string;
  submittedAt: string;
  /** Null when it is not known, is gone, or the caller cannot read the proposal. */
  submittedBy: ProjectProposalSubmitter | null;
  /** When a successful results run first selected it. Null when none did. */
  selectedAt: string | null;
  voteCount: number;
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

/**
 * The proposals a project was made from, in the order they were linked, with
 * when each was submitted and selected. As in the History, the submitter is
 * null where `readContext` cannot read the proposal.
 */
export const getProjectProposals = async ({
  projectId,
  readContext,
}: {
  projectId: string;
  /** Null when the caller cannot read the process, or there is none. */
  readContext: ProposalReadContext | null;
}): Promise<ProjectProposal[]> => {
  const origins = getProjectProposalOriginsQuery({ projectId, readContext });
  const rows = await db
    .select({
      id: origins.proposalId,
      profileId: proposals.profileId,
      title: profiles.name,
      submittedAt: origins.submittedAt,
      submitterProfileId: origins.submitterProfileId,
      selectedAt: origins.selectedAt,
      voteCount: origins.voteCount,
    })
    .from(origins)
    .innerJoin(proposals, eq(proposals.id, origins.proposalId))
    .innerJoin(profiles, eq(profiles.id, proposals.profileId))
    .orderBy(asc(origins.linkCreatedAt), asc(origins.linkId));

  const submitterIds = [
    ...new Set(
      rows.flatMap(({ submitterProfileId }) =>
        submitterProfileId ? [submitterProfileId] : [],
      ),
    ),
  ];
  const submitters =
    submitterIds.length > 0
      ? await db.query.profiles.findMany({
          where: { id: { in: submitterIds } },
          columns: { id: true, name: true, slug: true, type: true },
          with: {
            profileUsers: {
              columns: {},
              with: { authUser: { columns: { isAnonymous: true } } },
            },
          },
        })
      : [];
  const submittersById = new Map(
    submitters.map(({ profileUsers, ...submitter }) => [
      submitter.id,
      { ...submitter, isAnonymous: isAnonymousAuthor(profileUsers) },
    ]),
  );

  return rows.map(({ submitterProfileId, ...row }) => ({
    ...row,
    submittedBy:
      (submitterProfileId && submittersById.get(submitterProfileId)) || null,
  }));
};

/**
 * The live proposal links of a project, as a subquery for its History: when
 * each proposal was submitted and by whom, when a successful results run
 * first selected it, and its vote count. The submitter is null where
 * `readContext` cannot read the proposal, or is null itself.
 */
export const getProjectProposalOriginsQuery = ({
  projectId,
  readContext,
}: {
  projectId: string;
  /** Null when the caller cannot read the process. */
  readContext: ProposalReadContext | null;
}) => {
  const selectedAt = db
    .select({ executedAt: min(decisionProcessResults.executedAt) })
    .from(decisionProcessResults)
    .innerJoin(
      decisionProcessResultSelections,
      eq(
        decisionProcessResultSelections.processResultId,
        decisionProcessResults.id,
      ),
    )
    .where(
      and(
        eq(
          decisionProcessResults.processInstanceId,
          projectProposals.processInstanceId,
        ),
        eq(decisionProcessResults.success, true),
        eq(
          decisionProcessResultSelections.proposalId,
          projectProposals.proposalId,
        ),
      ),
    );

  const voteCount = db
    .select({ count: count() })
    .from(decisionsVoteProposals)
    .innerJoin(
      decisionsVoteSubmissions,
      eq(decisionsVoteSubmissions.id, decisionsVoteProposals.voteSubmissionId),
    )
    .where(
      and(
        eq(decisionsVoteProposals.proposalId, projectProposals.proposalId),
        eq(
          decisionsVoteSubmissions.processInstanceId,
          projectProposals.processInstanceId,
        ),
      ),
    );

  const linkCount = db
    .select({ count: count() })
    .from(projectProposals)
    .where(
      and(
        eq(projectProposals.projectId, projectId),
        isNull(projectProposals.deletedAt),
      ),
    );

  const submitterProfileId = readContext
    ? sql<
        string | null
      >`case when ${isProposalReadable(proposals, readContext)} then ${proposals.submittedByProfileId} end`
    : sql<string | null>`null::uuid`;

  return db
    .select({
      linkId: sql<string>`${projectProposals.id}`.as('link_id'),
      linkCreatedAt: sql<string>`${projectProposals.createdAt}`.as(
        'link_created_at',
      ),
      proposalId: sql<string>`${proposals.id}`.as('proposal_id'),
      submittedAt: sql<string>`${proposals.createdAt}`.as('submitted_at'),
      submitterProfileId: submitterProfileId.as('submitter_profile_id'),
      selectedAt: sql<string | null>`(${selectedAt})`.as('selected_at'),
      voteCount: sql<number>`(${voteCount})::int`.as('vote_count'),
      linkCount: sql<number>`(${linkCount})::int`.as('link_count'),
    })
    .from(projectProposals)
    .innerJoin(
      proposals,
      and(
        eq(proposals.id, projectProposals.proposalId),
        eq(proposals.processInstanceId, projectProposals.processInstanceId),
      ),
    )
    .where(
      and(
        eq(projectProposals.projectId, projectId),
        isNull(projectProposals.deletedAt),
        isNotNull(proposals.createdAt),
      ),
    )
    .as('project_proposal_origins');
};
