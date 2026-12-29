import {
  type SQL,
  and,
  count,
  db,
  desc,
  eq,
  ilike,
  isNull,
  or,
  sql,
} from '@op/db/client';
import {
  decisionProcessResultSelections,
  decisionProcessResults,
  decisionsVoteProposals,
  decisionsVoteSubmissions,
  objectsInStorage,
  processInstances,
  profiles,
  proposals,
} from '@op/db/schema';
import { alias } from 'drizzle-orm/pg-core';

import {
  type Paginated,
  decodeCursor,
  encodeCursor,
  getCursorCondition,
} from '../../utils';
import type { AccessUser } from '../access';
import { escapeLikePattern, splitSearchWords } from '../decision/utils/search';
import type { ListUnconvertedProposalsInput } from './schemas';
import {
  filterByProposalProjectAccess,
  isUnconvertedSelection,
  latestSuccessfulResultId,
} from './unconvertedProposals';

type UnconvertedProposal = {
  proposalId: string;
  /** The proposal's profile, which its page is addressed by. */
  proposalProfileId: string;
  title: string;
  processInstanceId: string;
  processName: string;
  submittedBy: {
    id: string;
    name: string;
    /** The path of the avatar in storage. Null when there is none. */
    avatarImageName: string | null;
  } | null;
  /** Null when nobody voted in the selection, as on the results page. */
  voteCount: number | null;
  /** When the selection was made. */
  selectedAt: string | null;
};

type ProposalCursor = { value: string; id: string };

const proposalProfiles = alias(profiles, 'proposal_profiles');
const submitterProfiles = alias(profiles, 'submitter_profiles');

/**
 * The selected proposals the caller may make a project from and that are not
 * a project yet, across processes, newest selection first. `query` matches
 * each word in the title or the submitter's name. A page can hold fewer items
 * than the limit: the database narrows to processes whose decisions the
 * caller administers, and the create rule decides each process.
 */
export const listUnconvertedProposals = async ({
  user,
  query,
  cursor,
  limit,
}: ListUnconvertedProposalsInput & {
  user: AccessUser;
}): Promise<Paginated<UnconvertedProposal>> => {
  const decodedCursor = cursor
    ? decodeCursor<ProposalCursor>(cursor)
    : undefined;

  const voteCount = db
    .select({ count: count() })
    .from(decisionsVoteProposals)
    .innerJoin(
      decisionsVoteSubmissions,
      eq(decisionsVoteSubmissions.id, decisionsVoteProposals.voteSubmissionId),
    )
    .where(
      and(
        eq(decisionsVoteProposals.proposalId, proposals.id),
        eq(decisionsVoteSubmissions.processInstanceId, processInstances.id),
      ),
    );

  const rows = await db
    .select({
      proposalId: proposals.id,
      proposalProfileId: proposals.profileId,
      title: proposalProfiles.name,
      processInstanceId: processInstances.id,
      processName: processInstances.name,
      submitterId: submitterProfiles.id,
      submitterName: submitterProfiles.name,
      submitterAvatarImageName: objectsInStorage.name,
      voteCount: sql<
        number | null
      >`case when ${decisionProcessResults.voterCount} > 0 then (${voteCount})::int end`,
      selectedAt: decisionProcessResults.executedAt,
    })
    .from(processInstances)
    .innerJoin(
      decisionProcessResults,
      eq(
        decisionProcessResults.id,
        latestSuccessfulResultId(processInstances.id),
      ),
    )
    .innerJoin(
      decisionProcessResultSelections,
      eq(
        decisionProcessResultSelections.processResultId,
        decisionProcessResults.id,
      ),
    )
    .innerJoin(
      proposals,
      and(
        eq(proposals.id, decisionProcessResultSelections.proposalId),
        eq(proposals.processInstanceId, processInstances.id),
      ),
    )
    .innerJoin(proposalProfiles, eq(proposalProfiles.id, proposals.profileId))
    .leftJoin(
      submitterProfiles,
      eq(submitterProfiles.id, proposals.submittedByProfileId),
    )
    .leftJoin(
      objectsInStorage,
      eq(objectsInStorage.id, submitterProfiles.avatarImageId),
    )
    .where(
      and(
        isNull(proposals.deletedAt),
        isUnconvertedSelection({
          user,
          proposalId: proposals.id,
          processInstanceId: processInstances.id,
          processProfileId: processInstances.profileId,
        }),
        matchesTitleOrSubmitter(query),
        getCursorCondition({
          column: decisionProcessResults.executedAt,
          tieBreakerColumn: proposals.id,
          cursor: decodedCursor,
          direction: 'desc',
        }),
      ),
    )
    .orderBy(desc(decisionProcessResults.executedAt), desc(proposals.id))
    .limit(limit + 1);

  const page = rows.slice(0, limit);
  const lastRow = page.at(-1);
  const next =
    rows.length > limit && lastRow?.selectedAt
      ? encodeCursor<ProposalCursor>({
          value: lastRow.selectedAt,
          id: lastRow.proposalId,
        })
      : null;
  const items = await filterByProposalProjectAccess({ user, rows: page });

  return {
    items: items.map(
      ({ submitterId, submitterName, submitterAvatarImageName, ...row }) => ({
        ...row,
        submittedBy:
          submitterId && submitterName
            ? {
                id: submitterId,
                name: submitterName,
                avatarImageName: submitterAvatarImageName,
              }
            : null,
      }),
    ),
    next,
  };
};

/** Each word of `query` in the proposal's title or its submitter's name. */
const matchesTitleOrSubmitter = (
  query: string | undefined,
): SQL | undefined => {
  const words = splitSearchWords(query);

  if (words.length === 0) {
    return undefined;
  }

  return and(
    ...words.map((word) => {
      const pattern = `%${escapeLikePattern(word)}%`;

      return or(
        ilike(proposalProfiles.name, pattern),
        ilike(submitterProfiles.name, pattern),
      );
    }),
  );
};
