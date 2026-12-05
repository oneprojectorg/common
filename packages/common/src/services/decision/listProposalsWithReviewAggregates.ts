import { and, db, eq, inArray, isNull } from '@op/db/client';
import {
  type Proposal,
  ProposalReviewState,
  ProposalStatus,
  proposalCategories,
  taxonomyTerms,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { checkPermission, permission } from 'access-zones';
import { z } from 'zod';

import { UnauthorizedError } from '../../utils';
import { assertProfileAccess } from '../assert';
import { getInstance } from './getInstance';
import { getProcessMembershipIndex } from './getProcessMembershipIndex';
import { getProposalDocumentsContent } from './getProposalDocumentsContent';
import { getProposalIdsForPhase } from './getProposalsForPhase';
import {
  OVERALL_RECOMMENDATION_KEY,
  getRubricScoringInfo,
} from './getRubricScoringInfo';
import { getCurrentProposalHistoryIds } from './proposal/history';
import { encodeProposalAuthor, proposalAuthorRelation } from './proposalAuthor';
import { parseProposalData } from './proposalDataSchema';
import { buildProposalListPreview } from './proposalListPreview';
import {
  type ProposalTemplateInstance,
  resolveProposalTemplates,
} from './resolveProposalTemplate';
import { isReviewOutOfDate } from './review/staleness';
import { assertCanReadPhaseReviews } from './reviewHelpers';
import { instanceOptionalPhaseRefSchema } from './schemas/instance';
import { isLastPhase } from './schemas/instanceData';
import {
  type ProposalCategoryItem,
  type ProposalsWithReviewAggregatesList,
  proposalsWithReviewAggregatesListSchema,
} from './schemas/reviews';
import type { RubricTemplateSchema } from './types';
import { getPhaseRubricTemplate } from './utils/phaseTemplates';

// ── Input schema ───────────────────────────────────────────────────────

/**
 * Single union schema for both dispatch modes:
 *   - filtered: caller passes `proposalIds`.
 *   - phase-scoped: no `proposalIds`, returns the whole phase.
 *
 * The second branch is `.strict()` so it rejects a `proposalIds` it cannot
 * use. Left open it would accept an invalid filtered read, drop the key, and
 * hand a caller who asked for a few proposals the entire phase.
 */
export const listProposalsWithReviewAggregatesInputSchema = z.union([
  instanceOptionalPhaseRefSchema.extend({
    proposalIds: z.array(z.uuid()).min(1),
  }),
  instanceOptionalPhaseRefSchema.strict(),
]);

export type ListProposalsWithReviewAggregatesInput = z.infer<
  typeof listProposalsWithReviewAggregatesInputSchema
>;

// ── Public entry ───────────────────────────────────────────────────────

/**
 * Proposal list with per-proposal review aggregates. Two dispatch modes
 * determined by input shape:
 *
 *   - filtered (`proposalIds` present): caller-owned ID list.
 *     Gated by `canReadPhaseReviews` — admins always, reviewers on a named
 *     `openReviews` phase (the same gate as the per-proposal review set).
 *   - phase-scoped: every proposal in the phase, `createdAt DESC`. Admin-only.
 */
export async function listProposalsWithReviewAggregates(
  input: ListProposalsWithReviewAggregatesInput & { user: User },
): Promise<ProposalsWithReviewAggregatesList> {
  const { user, processInstanceId } = input;

  const instance = await getInstance({ instanceId: processInstanceId, user });

  const phaseId = input.phaseId ?? instance.currentStateId ?? undefined;

  // Scoring follows the effective phase's rubric (the list is always
  // phase-scoped: explicit `phaseId`, else the current phase).
  const rubricTemplate = getPhaseRubricTemplate(
    {
      rubricTemplate: instance.instanceData.rubricTemplate,
      phases: instance.phases,
    },
    phaseId,
  );
  const scoredCriterionKeys = rubricTemplate
    ? getRubricScoringInfo(rubricTemplate)
        .criteria.filter((c) => c.scored)
        .map((c) => c.key)
    : [];

  // Filtered mode gates on the raw `phaseId`, not the effective one: a reviewer
  // must name the phase. The gate races the phase lookup, which never throws.
  if ('proposalIds' in input) {
    const [phaseProposalIds] = await Promise.all([
      getProposalIdsForPhase({ instance, phaseId }),
      assertCanReadPhaseReviews({ instance, phaseId: input.phaseId, user }),
    ]);

    return listProposalsFiltered({
      proposalIds: input.proposalIds,
      phaseProposalIds,
      processInstanceId,
      phaseId,
      scoredCriterionKeys,
      rubricTemplate,
      instance,
    });
  }

  if (!instance.profileId) {
    throw new UnauthorizedError("You don't have access to do this");
  }

  const [phaseProposalIds, roles] = await Promise.all([
    getProposalIdsForPhase({ instance, phaseId }),
    assertProfileAccess({
      user,
      profileId: instance.profileId,
      permissions: { decisions: permission.ADMIN },
    }),
  ]);

  return listPhaseProposalsWithAggregates({
    processInstanceId,
    phaseId,
    // Mirrors `updateProposal`, which also refuses every edit in the results phase.
    isEditable:
      checkPermission({ decisions: permission.UPDATE }, roles) &&
      !isLastPhase(instance.currentStateId, instance.phases),
    phaseProposalIds,
    scoredCriterionKeys,
    rubricTemplate,
    instance,
  });
}

// ── Filtered mode (caller-given proposalIds) ───────────────────────────

async function listProposalsFiltered({
  proposalIds,
  phaseProposalIds,
  processInstanceId,
  phaseId,
  scoredCriterionKeys,
  rubricTemplate,
  instance,
}: {
  proposalIds: string[];
  phaseProposalIds: string[];
  processInstanceId: string;
  phaseId: string | undefined;
  scoredCriterionKeys: string[];
  rubricTemplate: RubricTemplateSchema | null;
  instance: ProposalTemplateInstance & { profileId: string | null };
}): Promise<ProposalsWithReviewAggregatesList> {
  const phaseProposalIdSet = new Set(phaseProposalIds);
  const filteredProposalIds = proposalIds.filter((id) =>
    phaseProposalIdSet.has(id),
  );

  if (filteredProposalIds.length === 0) {
    return { items: [], rubricTemplate };
  }

  const [storedProposals, categoriesByProposalId, currentHistoryIdByProposal] =
    await Promise.all([
      db.query.proposals.findMany({
        // Defense-in-depth: getProposalsForPhase already drops detached IDs, but
        // re-apply the filter here so a bug upstream can't leak a CSAM row to
        // the review UI.
        where: {
          RAW: (table) =>
            and(
              inArray(table.id, filteredProposalIds),
              isNull(table.moderationDetachedAt),
            )!,
        },
        with: proposalRelations({ processInstanceId, phaseId }),
      }),
      getCategoriesByProposalIds(filteredProposalIds),
      getCurrentProposalHistoryIds({ proposalIds: filteredProposalIds }),
    ]);
  const [proposalsFull, authorMemberships] = await Promise.all([
    withSubmittedSystemFields({
      proposals: storedProposals,
      instance,
    }),
    // Review surfaces show the author, so the per-process anonymity choice
    // must be folded here — the raw row carries the real profile.
    getProcessMembershipIndex({
      instanceProfileId: instance.profileId,
      authors: storedProposals.map((proposal) => proposal.submittedBy),
    }),
  ]);

  const items = proposalsFull.map((proposal) => ({
    proposal: {
      ...proposal,
      submittedBy: proposal.submittedBy
        ? encodeProposalAuthor(proposal.submittedBy, authorMemberships)
        : proposal.submittedBy,
    },
    aggregates: getComputedReviewAggregates({
      reviewAssignments: proposal.reviewAssignments,
      scoredCriterionKeys,
      currentProposalHistoryId: currentHistoryIdByProposal.get(proposal.id),
    }),
    categories: categoriesByProposalId.get(proposal.id) ?? [],
  }));

  return proposalsWithReviewAggregatesListSchema.parse({
    items,
    rubricTemplate,
  });
}

// ── Phase-scoped mode (whole phase) ───────────────────────────────────

/** Unbounded, like `listSelectionCandidates`: an admin has to see the phase whole to act on it. */
async function listPhaseProposalsWithAggregates({
  processInstanceId,
  phaseId,
  isEditable,
  phaseProposalIds,
  scoredCriterionKeys,
  rubricTemplate,
  instance,
}: {
  processInstanceId: string;
  phaseId: string | undefined;
  isEditable: boolean;
  phaseProposalIds: string[];
  scoredCriterionKeys: string[];
  rubricTemplate: RubricTemplateSchema | null;
  instance: ProposalTemplateInstance & { profileId: string | null };
}): Promise<ProposalsWithReviewAggregatesList> {
  if (phaseProposalIds.length === 0) {
    return { items: [], rubricTemplate };
  }

  const storedRows = await db.query.proposals.findMany({
    // Defense-in-depth: `phaseProposalIds` is already detach-filtered by
    // getProposalsForPhase, but the extra `moderationDetachedAt IS NULL`
    // guards against a future caller / bug slipping a detached ID in.
    where: {
      RAW: (table) =>
        and(
          inArray(table.id, phaseProposalIds),
          isNull(table.moderationDetachedAt),
        )!,
    },
    with: proposalRelations({ processInstanceId, phaseId }),
    orderBy: { createdAt: 'desc', id: 'desc' },
  });

  if (storedRows.length === 0) {
    return { items: [], rubricTemplate };
  }

  const rowProposalIds = storedRows.map((p) => p.id);
  const [
    rows,
    categoriesByProposalId,
    currentHistoryIdByProposal,
    memberships,
  ] = await Promise.all([
    withSubmittedSystemFields({ proposals: storedRows, instance }),
    getCategoriesByProposalIds(rowProposalIds),
    getCurrentProposalHistoryIds({ proposalIds: rowProposalIds }),
    // Review surfaces show the author, so the per-process anonymity choice
    // must be folded here — the raw row carries the real profile.
    getProcessMembershipIndex({
      instanceProfileId: instance.profileId,
      authors: storedRows.map((proposal) => proposal.submittedBy),
    }),
  ]);

  const items = rows.map((proposal) => ({
    proposal: {
      ...proposal,
      submittedBy: proposal.submittedBy
        ? encodeProposalAuthor(proposal.submittedBy, memberships)
        : proposal.submittedBy,
      isEditable,
    },
    aggregates: getComputedReviewAggregates({
      reviewAssignments: proposal.reviewAssignments,
      scoredCriterionKeys,
      currentProposalHistoryId: currentHistoryIdByProposal.get(proposal.id),
    }),
    categories: categoriesByProposalId.get(proposal.id) ?? [],
  }));

  return proposalsWithReviewAggregatesListSchema.parse({
    items,
    rubricTemplate,
  });
}

// ── Helpers ────────────────────────────────────────────────────────────

/**
 * Overlays each proposal's title and budget from its collaboration document
 * onto `proposalData`, as the proposal list does. The stored copy can lag the
 * document (submit pins a version but stamps back only location and
 * category), and the results confirm step awards the budget shown here by
 * default.
 */
async function withSubmittedSystemFields<
  T extends Pick<Proposal, 'id' | 'status' | 'proposalData' | 'formSchemaId'>,
>({
  proposals,
  instance,
}: {
  proposals: T[];
  instance: ProposalTemplateInstance;
}): Promise<T[]> {
  const templateFor = await resolveProposalTemplates({ proposals, instance });
  const documentContentMap = await getProposalDocumentsContent(
    proposals.map((proposal) => ({
      id: proposal.id,
      proposalData: proposal.proposalData,
      proposalTemplate: templateFor(proposal.id),
      collaborationDocVersionId:
        proposal.status === ProposalStatus.DRAFT
          ? undefined
          : parseProposalData(proposal.proposalData).collaborationDocVersionId,
    })),
    // A single unavailable document must not break the whole list.
    { onFetchError: 'omit' },
  );

  return proposals.map((proposal) => {
    const parsed = parseProposalData(proposal.proposalData);
    const { systemFieldOverrides } = buildProposalListPreview({
      documentContent: documentContentMap.get(proposal.id),
      proposalTemplate: templateFor(proposal.id),
      existingBudget: parsed.budget,
    });
    return {
      ...proposal,
      proposalData: { ...parsed, ...systemFieldOverrides },
    };
  });
}

/** The review columns the aggregates and the staleness rule read. */
type ReviewAggregateRow = {
  state: string;
  reviewData: unknown;
  reviewedProposalHistoryId: string | null;
  submittedAt: string | null;
};

/**
 * `with` block for the proposal relational query — shared by filtered and
 * phase-scoped.
 */
export function proposalRelations({
  processInstanceId,
  phaseId,
}: {
  processInstanceId: string;
  phaseId: string | undefined;
}) {
  const assignmentWhere: Record<string, string> = { processInstanceId };
  if (phaseId) {
    assignmentWhere.phaseId = phaseId;
  }
  return {
    profile: { with: { avatarImage: true } },
    // Carries the author's profileUsers join so readers can fold the
    // per-process anonymity choice with encodeProposalAuthor.
    submittedBy: proposalAuthorRelation,
    reviewAssignments: {
      where: assignmentWhere,
      with: {
        reviewer: { with: { avatarImage: true } },
        reviews: true,
      },
    },
  } as const;
}

export async function getCategoriesByProposalIds(
  proposalIds: string[],
): Promise<Map<string, ProposalCategoryItem[]>> {
  const map = new Map<string, ProposalCategoryItem[]>();
  if (proposalIds.length === 0) {
    return map;
  }

  const rows = await db
    .select({
      proposalId: proposalCategories.proposalId,
      id: taxonomyTerms.id,
      label: taxonomyTerms.label,
      termUri: taxonomyTerms.termUri,
    })
    .from(proposalCategories)
    .innerJoin(
      taxonomyTerms,
      eq(taxonomyTerms.id, proposalCategories.taxonomyTermId),
    )
    .where(inArray(proposalCategories.proposalId, proposalIds));

  for (const row of rows) {
    const list = map.get(row.proposalId) ?? [];
    list.push({ id: row.id, label: row.label, termUri: row.termUri });
    map.set(row.proposalId, list);
  }
  return map;
}

/**
 * Per-proposal review aggregates computed from the loaded review assignments.
 * Duck-typed input — only the fields the function actually reads — so callers
 * can pass the relational query result directly without a named type.
 *
 * `proposal_reviews_assignment_unique` makes `reviews` 0-or-1; we read just
 * the first row even though the relation is declared as many.
 *
 * `currentProposalHistoryId` comes from one batched lookup per page — never
 * per row — so `outOfDateReviewsCount` costs no extra query.
 */
export function getComputedReviewAggregates({
  reviewAssignments,
  scoredCriterionKeys,
  currentProposalHistoryId,
}: {
  reviewAssignments: Array<{
    status: string;
    reviewer: unknown;
    assignedProposalHistoryId: string | null;
    reviews: Array<ReviewAggregateRow>;
  }>;
  scoredCriterionKeys: string[];
  currentProposalHistoryId: string | null | undefined;
}) {
  let reviewsSubmittedCount = 0;
  let outOfDateReviewsCount = 0;
  let totalScore = 0;
  const overallRecommendationCount: Record<string, number> = {};
  const reviewers: Array<{
    profile: unknown;
    status: string;
    submittedAt: string | null;
    isOutOfDate: boolean;
  }> = [];

  for (const assignment of reviewAssignments) {
    const review = assignment.reviews[0];
    const scored = getSubmittedReviewScore(review, scoredCriterionKeys);
    if (!scored) {
      reviewers.push({
        profile: assignment.reviewer,
        status: assignment.status,
        submittedAt: null,
        isOutOfDate: false,
      });
      continue;
    }
    const isOutOfDate = isReviewOutOfDate({
      assignment,
      review: review ?? null,
      currentProposalHistoryId,
    });
    reviewers.push({
      profile: assignment.reviewer,
      status: assignment.status,
      submittedAt: review?.submittedAt ?? null,
      isOutOfDate,
    });
    reviewsSubmittedCount += 1;
    if (isOutOfDate) {
      outOfDateReviewsCount += 1;
    }
    totalScore += scored.score;

    if (scored.overallRecommendation != null) {
      const recommendation = scored.overallRecommendation;
      overallRecommendationCount[recommendation] =
        (overallRecommendationCount[recommendation] ?? 0) + 1;
    }
  }

  const averageScore =
    reviewsSubmittedCount === 0 ? 0 : totalScore / reviewsSubmittedCount;

  return {
    assignmentsCount: reviewAssignments.length,
    reviewsSubmittedCount,
    outOfDateReviewsCount,
    averageScore,
    overallRecommendationCount,
    reviewers,
  };
}

/** Returns `null` for non-submitted rows so callers can gate and score in one pass. */
export function getSubmittedReviewScore(
  review: { state: string; reviewData: unknown } | null | undefined,
  scoredCriterionKeys: string[],
): { score: number; overallRecommendation: string | null } | null {
  if (!review || review.state !== ProposalReviewState.SUBMITTED) {
    return null;
  }

  const data = review.reviewData as {
    answers?: Record<string, unknown>;
  } | null;
  const answers = data?.answers ?? {};

  let score = 0;
  for (const key of scoredCriterionKeys) {
    const value = Number(answers[key]);
    if (Number.isFinite(value)) {
      score += value;
    }
  }

  const recommendation = answers[OVERALL_RECOMMENDATION_KEY];
  const overallRecommendation =
    recommendation == null ? null : String(recommendation);

  return { score, overallRecommendation };
}
