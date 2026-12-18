import {
  SQL,
  and,
  db,
  desc,
  eq,
  inArray,
  isNull,
  notInArray,
  or,
  sql,
} from '@op/db/client';
import { ProposalStatus, Visibility, proposals } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { checkPermission, permission } from 'access-zones';
import { count as countFn } from 'drizzle-orm';

import {
  PAGE_LIMIT,
  UnauthorizedError,
  decodeCursor,
  encodeCursor,
  getCursorCondition,
} from '../../utils';
import {
  assertInstanceProfileAccess,
  getCurrentProfileId,
  memberProfileIds,
  resolveAccessUserIds,
} from '../access';
import {
  getActivelyFlaggedItemIds,
  noActiveModerationFlag,
} from '../moderation/moderationVisibility';
import { getProcessPseudonymIndex } from './getProcessPseudonymIndex';
import { getProposalDocumentsContent } from './getProposalDocumentsContent';
import { getProposalRelationshipData } from './getProposalRelationshipData';
import { getSelectedProposalIds } from './getSelectedProposalIds';
import { ballotRankPosition, getVoterBallot } from './getVoterBallot';
import { hasAnyCategory } from './phaseProposalQuery';
import {
  encodeProposalAuthor,
  proposalAuthorRelation,
  proposalProfileColumns,
} from './proposalAuthor';
import { parseProposalData } from './proposalDataSchema';
import { buildProposalListPreview } from './proposalListPreview';
import { notSuperseded } from './proposalSupersession';
import { buildProposalTitleSearchCondition } from './proposalTitleSearch';
import {
  excludeRejectedUnlessAsked,
  isLikedByProfile,
} from './proposalVisibility';
import { resolveProposalFormSchemas } from './resolveProposalFormSchema';
import type { AllProposalsFilter } from './schemas/proposal';
import { getCategoryFilterIds } from './utils/categoryFilter';

/**
 * Returns proposals on the instance for the "All proposals" tab on the
 * results page. Drafts, duplicate, merged, and soft-deleted proposals are
 * excluded for everyone, and rejected ones unless asked for. Non-admin members
 * additionally see only visible proposals; decision admins also see hidden
 * proposals so they can audit and report on what was submitted to the process.
 */
export const listAllProposals = async ({
  input,
  user,
}: {
  input: AllProposalsFilter;
  user: User | undefined;
}) => {
  const { processInstanceId, status } = input;
  const categoryFilterIds = getCategoryFilterIds(input);
  const orderBy = input.orderBy ?? 'createdAt';
  const dir = input.dir ?? 'desc';

  const decodedCursor = input.cursor
    ? decodeCursor<{ value: string | Date; id: string }>(input.cursor)
    : undefined;

  // The caller's own grants unioned with public grants — used by the
  // moderation owner-exception subquery (proposal.profileId membership).
  const accessUserIds = resolveAccessUserIds(user);

  const [currentProfileId, instance] = await Promise.all([
    user ? getCurrentProfileId(user.id) : undefined,
    db.query.processInstances.findFirst({
      where: { id: processInstanceId },
    }),
  ]);

  if (!instance?.profileId) {
    throw new UnauthorizedError('User does not have access to this process');
  }

  const profileRoles = await assertInstanceProfileAccess({
    user,
    instance,
    profilePermissions: [
      { decisions: permission.ADMIN },
      { decisions: permission.READ },
    ],
    orgFallbackPermissions: [
      { decisions: permission.ADMIN },
      { decisions: permission.READ },
    ],
  });

  const isAdmin = checkPermission(
    { decisions: permission.ADMIN },
    profileRoles,
  );

  // Likes are private, like ballots — a caller may only request their own.
  if (input.likedByProfileId && currentProfileId !== input.likedByProfileId) {
    throw new UnauthorizedError('You can only view your own likes');
  }

  if (
    input.submittedByProfileId &&
    currentProfileId !== input.submittedByProfileId
  ) {
    throw new UnauthorizedError('You can only filter by your own proposals');
  }

  // Ballots are private — a caller may only request their own.
  let votedProposalIds: string[] | undefined;
  let rankedBallotIds: string[] | undefined;
  if (input.votedByProfileId) {
    if (currentProfileId !== input.votedByProfileId) {
      throw new UnauthorizedError('You can only view your own ballot');
    }
    const ballot = await getVoterBallot({
      processInstanceId,
      profileId: input.votedByProfileId,
    });
    votedProposalIds = ballot.proposalIds;
    rankedBallotIds = ballot.ranked ? ballot.proposalIds : undefined;
  }

  // A ranked ballot comes back whole, in rank order: its ids are already in
  // hand, so one page holds every row and no cursor is needed.
  const limit = rankedBallotIds?.length ?? input.limit ?? PAGE_LIMIT.lg;

  // Shared by the data and count queries; param'd on the table ref so it works
  // for both the relational `RAW` alias and the plain schema table.
  const buildBaseConditions = (t: typeof proposals): SQL =>
    and(
      getAllProposalsFilter({ proposalsTable: t, processInstanceId, status }),
      buildProposalTitleSearchCondition(t, input.search),
      input.submittedByProfileId
        ? eq(t.submittedByProfileId, input.submittedByProfileId)
        : undefined,
      input.likedByProfileId
        ? isLikedByProfile(t, input.likedByProfileId)
        : undefined,
      votedProposalIds
        ? votedProposalIds.length > 0
          ? inArray(t.id, votedProposalIds)
          : sql`false`
        : undefined,
      categoryFilterIds.length > 0
        ? hasAnyCategory({ proposalsTable: t, categoryIds: categoryFilterIds })
        : undefined,
      isAdmin ? undefined : eq(t.visibility, Visibility.VISIBLE),
      // Items with an active moderation flag are hidden from everyone
      // except members of the proposal's own profile (the same audience
      // getProposal grants it to, so list and detail agree); admins skip
      // the filter.
      isAdmin
        ? undefined
        : or(
            noActiveModerationFlag('proposal', t.id),
            inArray(t.profileId, memberProfileIds(accessUserIds)),
          ),
    )!;

  // Cursor lives only on the data query, so `total` stays the full match count.
  const [proposalList, countResult] = await Promise.all([
    db.query.proposals.findMany({
      where: {
        RAW: (table) =>
          and(
            buildBaseConditions(table),
            rankedBallotIds
              ? undefined
              : getCursorCondition({
                  column: table[orderBy],
                  tieBreakerColumn: table.id,
                  cursor: decodedCursor,
                  direction: dir,
                }),
          )!,
      },
      with: {
        submittedBy: proposalAuthorRelation,
        profile: { columns: proposalProfileColumns },
      },
      limit: limit + 1, // Fetch one extra to check whether there's a next page.
      // `id` tie-break: without it, rows sharing the sort value are skipped at page boundaries.
      orderBy: (table, { asc, desc }) => {
        if (rankedBallotIds) {
          return [
            asc(
              ballotRankPosition({
                rankedProposalIds: rankedBallotIds,
                proposalId: table.id,
              }),
            ),
            asc(table.id),
          ];
        }
        return dir === 'asc'
          ? [asc(table[orderBy]), asc(table.id)]
          : [desc(table[orderBy]), desc(table.id)];
      },
    }),
    db
      .select({ count: countFn() })
      .from(proposals)
      .where(buildBaseConditions(proposals)),
  ]);

  const total = Number(countResult[0]?.count ?? 0);
  const hasMore = proposalList.length > limit;
  const pageItems = hasMore ? proposalList.slice(0, limit) : proposalList;

  const formSchemaFor = await resolveProposalFormSchemas({
    proposals: pageItems,
    instance,
  });

  const profileIds = pageItems
    .map((proposal) => proposal.profileId)
    .filter((id): id is string => Boolean(id));

  const [
    relationshipData,
    authorPseudonyms,
    documentContentMap,
    selectedIds,
    flaggedIds,
  ] = await Promise.all([
    getProposalRelationshipData({ profileIds, currentProfileId }),
    getProcessPseudonymIndex({
      viewerAuthUserId: user?.id,
      instanceProfileId: instance.profileId,
      authors: pageItems.map((proposal) => proposal.submittedBy),
    }),
    getProposalDocumentsContent(
      pageItems.map((proposal) => ({
        id: proposal.id,
        proposalData: proposal.proposalData,
        formSchema: formSchemaFor(proposal.id),
        // Everything here is submitted (drafts are excluded above), so the
        // pinned version keys the immutable collab-doc cache.
        collaborationDocVersionId: parseProposalData(proposal.proposalData)
          .collaborationDocVersionId,
      })),
      // A single unavailable document must not break the whole list.
      { onFetchError: 'omit' },
    ),
    getSelectedProposalIds(processInstanceId),
    // Flagged items reach this point only for their creator or an admin —
    // decorate them so the UI can render the "Flagged" indicator.
    getActivelyFlaggedItemIds(
      'proposal',
      pageItems.map((proposal) => proposal.id),
    ),
  ]);

  const items = pageItems.map((proposal) => {
    const rawSubmittedBy = Array.isArray(proposal.submittedBy)
      ? proposal.submittedBy[0]
      : proposal.submittedBy;
    const submittedBy = rawSubmittedBy
      ? encodeProposalAuthor(rawSubmittedBy, authorPseudonyms)
      : rawSubmittedBy;
    const profile = Array.isArray(proposal.profile)
      ? proposal.profile[0]
      : proposal.profile;
    const relationshipInfo = relationshipData.get(proposal.profileId);

    const formSchema = formSchemaFor(proposal.id);

    // List rows ship a precomputed plain-text preview plus fragment-resolved
    // system fields instead of the full document fragments.
    const parsedProposalData = parseProposalData(proposal.proposalData);
    const { previewText, systemFieldOverrides } = buildProposalListPreview({
      documentContent: documentContentMap.get(proposal.id),
      formSchema,
      existingBudget: parsedProposalData.budget,
    });

    return {
      id: proposal.id,
      processInstanceId: proposal.processInstanceId,
      formSchemaId: proposal.formSchemaId,
      proposalData: {
        ...parsedProposalData,
        ...systemFieldOverrides,
      },
      status: proposal.status,
      visibility: proposal.visibility,
      createdAt: proposal.createdAt,
      updatedAt: proposal.updatedAt,
      profileId: proposal.profileId,
      submittedBy,
      profile,
      likesCount: relationshipInfo?.likesCount || 0,
      followersCount: relationshipInfo?.followersCount || 0,
      isLikedByUser: relationshipInfo?.isLikedByUser || false,
      isFollowedByUser: relationshipInfo?.isFollowedByUser || false,
      commentsCount: relationshipInfo?.commentsCount || 0,
      isSelected: selectedIds.has(proposal.id),
      isFlagged: flaggedIds.has(proposal.id),
      previewText: previewText ?? undefined,
      formSchema,
    };
  });

  const lastItem = items[items.length - 1];
  const cursorValue = lastItem ? lastItem[orderBy] : null;
  // `!= null` (not a truthy check) so a falsy-but-valid sort value — e.g. a
  // rubric score of 0 — still produces a cursor instead of silently ending.
  const next =
    hasMore && lastItem && cursorValue != null
      ? encodeCursor<{ value: string | Date; id: string }>({
          value: cursorValue,
          id: lastItem.id,
        })
      : null;

  return { items, total, next };
};

/**
 * Ids of the "All proposals" set as an admin sees it, newest first and capped
 * at `limit`. `total` counts the whole set. The process-wide export reads it.
 */
export const listAllProposalIds = async ({
  processInstanceId,
  limit,
}: {
  processInstanceId: string;
  limit: number;
}): Promise<{ proposalIds: string[]; total: number }> => {
  // The window count runs before LIMIT, so it counts every matching row.
  const rows = await db
    .select({
      id: proposals.id,
      total: sql<number>`count(*) over()`.mapWith(Number),
    })
    .from(proposals)
    .where(
      getAllProposalsFilter({ proposalsTable: proposals, processInstanceId }),
    )
    .orderBy(desc(proposals.createdAt), desc(proposals.id))
    .limit(limit);

  return {
    proposalIds: rows.map((row) => row.id),
    total: rows[0]?.total ?? 0,
  };
};

/**
 * The "All proposals" set before the optional filters and the non-admin
 * visibility rules.
 */
const getAllProposalsFilter = ({
  proposalsTable,
  processInstanceId,
  status,
}: {
  proposalsTable: typeof proposals;
  processInstanceId: string;
  status?: ProposalStatus;
}): SQL =>
  and(
    eq(proposalsTable.processInstanceId, processInstanceId),
    status ? eq(proposalsTable.status, status) : undefined,
    excludeRejectedUnlessAsked({ proposalsTable, status }),
    notInArray(proposalsTable.status, [
      ProposalStatus.DRAFT,
      ProposalStatus.DUPLICATE,
    ]),
    notSuperseded({ proposalId: proposalsTable.id, processInstanceId }),
    isNull(proposalsTable.deletedAt),
    // Moderation-detached (CSAM) proposals are invisible to everyone —
    // admins included. No source of proposal-facing UI shows detached rows.
    isNull(proposalsTable.moderationDetachedAt),
  )!;
