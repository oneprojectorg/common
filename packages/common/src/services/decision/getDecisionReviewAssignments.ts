import { aliasedTable, db, eq, inArray } from '@op/db/client';
import { profiles, proposals } from '@op/db/schema';
import { z } from 'zod';

import { NotFoundError } from '../../utils';
import { toAccountContact } from '../profile/schemas/accountContact';
import { withAccountContact } from '../profile/withAccountContact';
import { getEligibleReviewerProfileIds } from './getEligibleReviewerProfileIds';
import { getProcessMembershipIndex } from './getProcessMembershipIndex';
import { getProposalDocumentsContent } from './getProposalDocumentsContent';
import { getProposalIdsForPhase } from './getProposalsForPhase';
import { getCategoriesByProposalIds } from './listProposalsWithReviewAggregates';
import {
  type AuthorProfileUsers,
  getAuthorPseudonym,
  isAnonymousAuthor,
} from './proposalAuthor';
import { type BudgetData, parseProposalData } from './proposalDataSchema';
import { buildProposalListPreview } from './proposalListPreview';
import { resolveProposalTemplates } from './resolveProposalTemplate';
import { eligibleAssignmentPredicate } from './reviews/assignmentEligibility';
import {
  type AdminDecisionReviewAssignments,
  adminDecisionReviewAssignmentsSchema,
} from './schemas/adminDecisionInstance';
import type { ProposalCategoryItem } from './schemas/proposalCategory';

const proposalTitleData = z.object({ title: z.string().nullish() }).partial();

/** Edits write the title to the profile, so proposalData.title is a legacy fallback. */
function resolveProposalTitle(
  profileName: string | null,
  proposalData: unknown,
): string | null {
  if (profileName) {
    return profileName;
  }
  const parsed = proposalTitleData.safeParse(proposalData);
  return parsed.success ? (parsed.data.title ?? null) : null;
}

/** Accumulator shape; enum fields validated by the output schema parse. */
interface ReviewerRollup {
  profile: { id: string; name: string | null; slug: string | null };
  assignedCount: number;
  submittedCount: number;
  draftCount: number;
  lastSubmittedAt: string | null;
  assignments: Array<{
    id: string;
    proposalId: string;
    proposalTitle: string | null;
    status: string;
    reviewState: string | null;
    submittedAt: string | null;
    categories: ProposalCategoryItem[];
    author: { id: string; name: string | null; slug: string | null } | null;
    previewText: string | null;
    budget: BudgetData | null;
  }>;
}

/**
 * Per-reviewer rollups for one phase plus the manual-assignment dialog's
 * candidate lists. Carries no authorization of its own — callers gate it.
 */
export async function getDecisionReviewAssignments({
  instanceId,
  phaseId,
}: {
  instanceId: string;
  /** Omit for every phase. */
  phaseId?: string;
}): Promise<AdminDecisionReviewAssignments> {
  const instance = await db.query.processInstances.findFirst({
    where: { id: instanceId },
    columns: {
      id: true,
      profileId: true,
      processId: true,
      instanceData: true,
      currentStateId: true,
    },
  });

  if (!instance) {
    throw new NotFoundError('Decision instance not found');
  }

  // Not paginated: bounded by reviewers × proposals of a single process.
  const [assignments, eligibleProfileIds, phaseProposalIds] = await Promise.all(
    [
      db.query.proposalReviewAssignments.findMany({
        where: {
          // The phase's pool, the set each reviewer's own list draws from. It
          // also keeps deleted and moderation-detached proposals, which even
          // admins cannot reach, out of this view.
          RAW: (table) =>
            eligibleAssignmentPredicate(table, {
              processInstanceId: instanceId,
              phaseId,
            }),
        },
        with: {
          reviewer: { columns: { id: true, name: true, slug: true } },
          reviews: {
            columns: { state: true, submittedAt: true },
          },
          proposal: {
            columns: { id: true, proposalData: true, formSchemaId: true },
            with: {
              profile: { columns: { name: true } },
              submittedBy: {
                columns: {
                  id: true,
                  name: true,
                  slug: true,
                },
                with: {
                  profileUsers: {
                    columns: { authUserId: true },
                    with: {
                      authUser: { columns: { isAnonymous: true } },
                    },
                  },
                },
              },
            },
          },
        },
        orderBy: { assignedAt: 'asc' },
      }),
      instance.profileId
        ? getEligibleReviewerProfileIds({
            decisionProfileId: instance.profileId,
          })
        : Promise.resolve<string[]>([]),
      // A plain status filter would miss snapshot-attached proposals.
      getProposalIdsForPhase({ instance, phaseId }),
    ],
  );

  const categorizedProposalIds = [
    ...new Set([
      ...phaseProposalIds,
      ...assignments.map((assignment) => assignment.proposalId),
    ]),
  ];

  const proposalProfiles = aliasedTable(profiles, 'proposal_profiles');
  const assignableProposalsPromise =
    phaseProposalIds.length > 0
      ? db
          .select({
            id: proposals.id,
            proposalData: proposals.proposalData,
            profileName: proposalProfiles.name,
            submittedByProfileId: proposals.submittedByProfileId,
            authorId: profiles.id,
            authorName: profiles.name,
            authorSlug: profiles.slug,
          })
          .from(proposals)
          .leftJoin(profiles, eq(proposals.submittedByProfileId, profiles.id))
          .leftJoin(
            proposalProfiles,
            eq(proposals.profileId, proposalProfiles.id),
          )
          .where(inArray(proposals.id, phaseProposalIds))
      : Promise.resolve([]);

  const eligibleReviewersPromise =
    eligibleProfileIds.length > 0
      ? db.query.profiles.findMany({
          where: { id: { in: eligibleProfileIds } },
          columns: { id: true, name: true, slug: true },
          with: withAccountContact,
        })
      : Promise.resolve([]);

  // Reviewers share proposals, so fetch and parse each snapshot once.
  const assignedProposals = [
    ...new Map(
      assignments.map((assignment) => [
        assignment.proposal.id,
        assignment.proposal,
      ]),
    ).values(),
  ];

  // Needed to read preview text out of the document fragments, exactly like
  // the proposal list reads.
  const templateFor = await resolveProposalTemplates({
    proposals: assignedProposals,
    instance,
  });

  const [
    assignableProposals,
    eligibleReviewers,
    categoriesByProposalId,
    documentContentMap,
  ] = await Promise.all([
    assignableProposalsPromise,
    eligibleReviewersPromise,
    getCategoriesByProposalIds(categorizedProposalIds),
    getProposalDocumentsContent(
      assignedProposals.map((proposal) => ({
        id: proposal.id,
        proposalData: proposal.proposalData,
        proposalTemplate: templateFor(proposal.id),
        collaborationDocVersionId: parseProposalData(proposal.proposalData)
          .collaborationDocVersionId,
      })),
      // A single unavailable document must not break the whole read.
      { onFetchError: 'omit' },
    ),
  ]);

  // The membership index covers every author this view names: assignment
  // authors carry their profileUsers on the row; assignable-list authors come
  // from a raw select, so their account links are fetched here.
  const assignableAuthorIds = [
    ...new Set(
      assignableProposals
        .map((proposal) => proposal.authorId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const assignableAuthors =
    assignableAuthorIds.length > 0
      ? await db.query.profiles.findMany({
          where: { id: { in: assignableAuthorIds } },
          columns: { id: true },
          with: {
            profileUsers: {
              columns: { authUserId: true },
              with: { authUser: { columns: { isAnonymous: true } } },
            },
          },
        })
      : [];
  const assignableAuthorUsersById = new Map<string, AuthorProfileUsers>(
    assignableAuthors.map((author) => [author.id, author.profileUsers]),
  );
  const authorMemberships = await getProcessMembershipIndex({
    instanceProfileId: instance.profileId,
    authors: [
      ...assignments.map((assignment) => assignment.proposal.submittedBy),
      ...assignableAuthors,
    ],
  });

  // An anonymous author gets no profile link and renders the per-process
  // pseudonym instead of the profile name (see proposalAuthor.ts).
  const toAuthorRef = (author: {
    id: string;
    name: string | null;
    slug: string | null;
    profileUsers: AuthorProfileUsers;
  }): { id: string; name: string | null; slug: string | null } => {
    const anonymous = isAnonymousAuthor(author.profileUsers, authorMemberships);
    if (!anonymous) {
      return { id: author.id, name: author.name, slug: author.slug };
    }
    return {
      id: author.id,
      name:
        getAuthorPseudonym(author.profileUsers, authorMemberships) ??
        author.name,
      slug: '',
    };
  };

  const byReviewer = new Map<string, ReviewerRollup>();
  const cardFieldsByProposalId = new Map<
    string,
    { previewText: string | null; budget: BudgetData | null }
  >();

  // Same preview + budget resolution as the proposal list rows: body text and
  // budget come from the pinned document fragments, falling back to the
  // proposalData snapshot (and legacy HTML descriptions).
  const buildCardFields = (proposal: {
    id: string;
    proposalData: unknown;
  }): { previewText: string | null; budget: BudgetData | null } => {
    const parsed = parseProposalData(proposal.proposalData);
    const { previewText, systemFieldOverrides } = buildProposalListPreview({
      documentContent: documentContentMap.get(proposal.id),
      proposalTemplate: templateFor(proposal.id),
      existingBudget: parsed.budget,
    });

    return {
      previewText,
      budget: systemFieldOverrides.budget ?? parsed.budget ?? null,
    };
  };

  for (const assignment of assignments) {
    // assignmentId is UNIQUE on reviews, so there is 0 or 1 row.
    const review = assignment.reviews[0] ?? null;

    const reviewer = byReviewer.get(assignment.reviewerProfileId) ?? {
      profile: {
        id: assignment.reviewer.id,
        name: assignment.reviewer.name,
        slug: assignment.reviewer.slug,
      },
      assignedCount: 0,
      submittedCount: 0,
      draftCount: 0,
      lastSubmittedAt: null,
      assignments: [],
    };

    reviewer.assignedCount += 1;
    if (review?.state === 'submitted') {
      reviewer.submittedCount += 1;
      if (
        review.submittedAt &&
        (!reviewer.lastSubmittedAt ||
          review.submittedAt > reviewer.lastSubmittedAt)
      ) {
        reviewer.lastSubmittedAt = review.submittedAt;
      }
    }
    if (review?.state === 'draft') {
      reviewer.draftCount += 1;
    }

    let cardFields = cardFieldsByProposalId.get(assignment.proposal.id);
    if (!cardFields) {
      cardFields = buildCardFields(assignment.proposal);
      cardFieldsByProposalId.set(assignment.proposal.id, cardFields);
    }

    reviewer.assignments.push({
      id: assignment.id,
      proposalId: assignment.proposal.id,
      proposalTitle: resolveProposalTitle(
        assignment.proposal.profile.name,
        assignment.proposal.proposalData,
      ),
      status: assignment.status,
      reviewState: review?.state ?? null,
      submittedAt: review?.submittedAt ?? null,
      categories: categoriesByProposalId.get(assignment.proposal.id) ?? [],
      // Declared non-optional, but the column is nullable — an unattributed
      // proposal is null at runtime.
      author: assignment.proposal.submittedBy
        ? toAuthorRef(assignment.proposal.submittedBy)
        : null,
      previewText: cardFields.previewText,
      budget: cardFields.budget,
    });

    byReviewer.set(assignment.reviewerProfileId, reviewer);
  }

  const reviewers = [...byReviewer.values()].sort(
    (a, b) =>
      b.submittedCount - a.submittedCount ||
      (a.profile.name ?? '').localeCompare(b.profile.name ?? ''),
  );

  return adminDecisionReviewAssignmentsSchema.parse({
    reviewers,
    totalAssignments: assignments.length,
    eligibleReviewers: eligibleReviewers
      .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''))
      .map(({ account, ...reviewer }) => ({
        ...reviewer,
        contact: toAccountContact(account?.authUser),
      })),
    proposals: assignableProposals.map((proposal) => {
      return {
        id: proposal.id,
        title: resolveProposalTitle(
          proposal.profileName,
          proposal.proposalData,
        ),
        submittedByProfileId: proposal.submittedByProfileId,
        categories: categoriesByProposalId.get(proposal.id) ?? [],
        author: proposal.authorId
          ? toAuthorRef({
              id: proposal.authorId,
              name: proposal.authorName,
              slug: proposal.authorSlug,
              profileUsers:
                assignableAuthorUsersById.get(proposal.authorId) ?? null,
            })
          : null,
      };
    }),
  });
}
