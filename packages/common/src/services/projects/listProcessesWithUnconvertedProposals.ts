import { and, count, db, desc, eq, sql } from '@op/db/client';
import {
  decisionProcessResultSelections,
  decisionProcessResults,
  processInstances,
  profiles,
} from '@op/db/schema';

import {
  type Paginated,
  decodeCursor,
  encodeCursor,
  getCursorCondition,
} from '../../utils';
import type { AccessUser } from '../access';
import type { ListProcessesWithUnconvertedProposalsInput } from './schemas';
import {
  filterByProposalProjectAccess,
  isUnconvertedSelection,
  latestSuccessfulResultId,
} from './unconvertedProposals';

type ProcessWithUnconvertedProposals = {
  processInstanceId: string;
  name: string;
  slug: string;
  /** The path of the process's cover image in storage. Null when it has none. */
  heroImage: string | null;
  /** How many proposals of the current selection are not a project yet. */
  unconvertedProposalCount: number;
  /** When the current selection was made. */
  selectedAt: string | null;
};

type ProcessCursor = { value: string; id: string };

/**
 * The processes in which the caller may make projects from proposals, and
 * whose latest successful selection has proposals that are not a project
 * yet, with how many, newest selection first. A page can hold fewer items
 * than the limit: the database narrows the processes to those whose
 * decisions the caller administers, and the create rule decides each one.
 */
export const listProcessesWithUnconvertedProposals = async ({
  user,
  cursor,
  limit,
}: ListProcessesWithUnconvertedProposalsInput & {
  user: AccessUser;
}): Promise<Paginated<ProcessWithUnconvertedProposals>> => {
  const decodedCursor = cursor
    ? decodeCursor<ProcessCursor>(cursor)
    : undefined;

  const rows = await db
    .select({
      processInstanceId: processInstances.id,
      name: profiles.name,
      slug: profiles.slug,
      heroImage: sql<
        string | null
      >`${processInstances.instanceData} -> 'overview' ->> 'heroImage'`,
      unconvertedProposalCount: count(),
      selectedAt: decisionProcessResults.executedAt,
    })
    .from(processInstances)
    .innerJoin(profiles, eq(profiles.id, processInstances.profileId))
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
    .where(
      and(
        isUnconvertedSelection({
          user,
          proposalId: decisionProcessResultSelections.proposalId,
          processInstanceId: processInstances.id,
          processProfileId: processInstances.profileId,
        }),
        getCursorCondition({
          column: decisionProcessResults.executedAt,
          tieBreakerColumn: processInstances.id,
          cursor: decodedCursor,
          direction: 'desc',
        }),
      ),
    )
    .groupBy(
      processInstances.id,
      profiles.name,
      profiles.slug,
      decisionProcessResults.id,
    )
    .orderBy(desc(decisionProcessResults.executedAt), desc(processInstances.id))
    .limit(limit + 1);

  const page = rows.slice(0, limit);
  const lastRow = page.at(-1);
  const next =
    rows.length > limit && lastRow?.selectedAt
      ? encodeCursor<ProcessCursor>({
          value: lastRow.selectedAt,
          id: lastRow.processInstanceId,
        })
      : null;

  return {
    items: await filterByProposalProjectAccess({ user, rows: page }),
    next,
  };
};
