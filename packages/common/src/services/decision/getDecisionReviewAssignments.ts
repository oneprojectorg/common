import { db } from '@op/db/client';
import { z } from 'zod';

import { NotFoundError } from '../../utils';
import { toAccountContact } from '../profile/schemas/accountContact';
import { withAccountContact } from '../profile/withAccountContact';
import { getEligibleReviewerProfileIds } from './getEligibleReviewerProfileIds';
import { getProcessPseudonymIndex } from './getProcessPseudonymIndex';
import { getProposalDocumentsContent } from './getProposalDocumentsContent';
import { getProposalIdsForPhase } from './getProposalsForPhase';
import { getCategoriesByProposalIds } from './listProposalsWithReviewAggregates';
import {
  type AuthorProfileUsers,
  encodeProposalAuthor,
  proposalAuthorRelation,
} from './proposalAuthor';
import { type BudgetData, parseProposalData } from './proposalDataSchema';
import { buildProposalListPreview } from './proposalListPreview';
import { toPseudonymousProfile } from './pseudonymousProfileId';
import { resolveProposalFormSchemas } from './resolveProposalFormSchema';
import { getReviewerPseudonyms } from './reviewerPseudonyms';
import { eligibleAssignmentPredicate } from './reviews/assignmentEligibility';
import {
  type AdminDecisionReviewAssignments,
  type adminAuthorRefSchema,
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
  profile: ReviewerRef;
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
    author: AuthorRef | null;
    previewText: string | null;
    budget: BudgetData | null;
  }>;
}

type AuthorRef = z.infer<typeof adminAuthorRefSchema>;

interface ReviewerRef {
  id: string;
  name: string | null;
  slug: string | null;
  participantNumber?: number;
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
            ...(phaseId && {
              phase: { processInstanceId: instanceId, phaseId },
            }),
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

  const assignableProposalsPromise =
    phaseProposalIds.length > 0
      ? db.query.proposals.findMany({
          where: { id: { in: phaseProposalIds } },
          columns: { id: true, proposalData: true },
          with: {
            profile: { columns: { name: true } },
            submittedBy: proposalAuthorRelation,
          },
        })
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
  const formSchemaFor = await resolveProposalFormSchemas({
    proposals: assignedProposals,
    instance,
  });

  const [
    assignableProposals,
    eligibleReviewers,
    reviewerPseudonyms,
    categoriesByProposalId,
    documentContentMap,
  ] = await Promise.all([
    assignableProposalsPromise,
    eligibleReviewersPromise,
    getReviewerPseudonyms(instance.profileId, [
      ...new Set([
        ...eligibleProfileIds,
        ...assignments.map((assignment) => assignment.reviewerProfileId),
      ]),
    ]),
    getCategoriesByProposalIds(categorizedProposalIds),
    getProposalDocumentsContent(
      assignedProposals.map((proposal) => ({
        id: proposal.id,
        proposalData: proposal.proposalData,
        formSchema: formSchemaFor(proposal.id),
        collaborationDocVersionId: parseProposalData(proposal.proposalData)
          .collaborationDocVersionId,
      })),
      // A single unavailable document must not break the whole read.
      { onFetchError: 'omit' },
    ),
  ]);

  const authorPseudonyms = await getProcessPseudonymIndex({
    instanceProfileId: instance.profileId,
    authors: [
      ...assignments.map((assignment) => assignment.proposal.submittedBy),
      ...assignableProposals.map((proposal) => proposal.submittedBy),
    ],
  });

  const toAuthorRef = (author: {
    id: string;
    name: string | null;
    slug: string | null;
    profileUsers: AuthorProfileUsers;
  }): AuthorRef => {
    const encoded = encodeProposalAuthor(author, authorPseudonyms);
    return {
      id: encoded.id,
      name: encoded.name,
      slug: encoded.slug,
      participantNumber: encoded.participantNumber,
    };
  };

  const toReviewerRef = (profile: ReviewerRef): ReviewerRef => {
    const participantNumber = reviewerPseudonyms.get(profile.id);
    return participantNumber === undefined || !instance.profileId
      ? profile
      : toPseudonymousProfile(profile, {
          scopeProfileId: instance.profileId,
          participantNumber,
          keepId: false,
        });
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
      formSchema: formSchemaFor(proposal.id),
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
      profile: toReviewerRef(assignment.reviewer),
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
      (a.profile.name ?? '').localeCompare(b.profile.name ?? '') ||
      (a.profile.participantNumber ?? 0) - (b.profile.participantNumber ?? 0),
  );

  return adminDecisionReviewAssignmentsSchema.parse({
    reviewers,
    totalAssignments: assignments.length,
    eligibleReviewers: eligibleReviewers
      .map(({ account, ...reviewer }) => {
        const shown = toReviewerRef(reviewer);
        return {
          ...shown,
          contact:
            shown.participantNumber === undefined
              ? toAccountContact(account?.authUser)
              : null,
        };
      })
      .sort(
        (a, b) =>
          (a.name ?? '').localeCompare(b.name ?? '') ||
          (a.participantNumber ?? 0) - (b.participantNumber ?? 0),
      ),
    proposals: assignableProposals.map((proposal) => {
      const author = proposal.submittedBy
        ? toAuthorRef(proposal.submittedBy)
        : null;
      return {
        id: proposal.id,
        title: resolveProposalTitle(
          proposal.profile?.name ?? null,
          proposal.proposalData,
        ),
        submittedByProfileId: author?.id ?? null,
        categories: categoriesByProposalId.get(proposal.id) ?? [],
        author,
      };
    }),
  });
}
