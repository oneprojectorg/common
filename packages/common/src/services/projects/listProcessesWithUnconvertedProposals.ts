import {
  type AnyColumn,
  type SQL,
  and,
  count,
  db,
  desc,
  eq,
  exists,
  isNull,
  notExists,
  or,
  sql,
} from '@op/db/client';
import {
  accessRolePermissionsOnAccessZones,
  accessZones,
  decisionProcessResultSelections,
  decisionProcessResults,
  processInstances,
  profileUserPermissionsOnAccessZones,
  profileUserToAccessRoles,
  profileUsers,
  profiles,
  projectProposals,
} from '@op/db/schema';
import { permission } from 'access-zones';
import { alias } from 'drizzle-orm/pg-core';

import {
  type Paginated,
  decodeCursor,
  encodeCursor,
  getCursorCondition,
} from '../../utils';
import type { AccessUser } from '../access';
import { notSuperseded } from '../decision/proposalSupersession';
import { canCreateProjectsFromProposals } from './projectProposalAccess';
import type { ListProcessesWithUnconvertedProposalsInput } from './schemas';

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

const latestResults = alias(decisionProcessResults, 'latest_results');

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
        administersDecisionsOf({ user, profileId: processInstances.profileId }),
        notExists(
          db
            .select({ id: projectProposals.id })
            .from(projectProposals)
            .where(
              eq(
                projectProposals.proposalId,
                decisionProcessResultSelections.proposalId,
              ),
            ),
        ),
        notSuperseded({
          proposalId: decisionProcessResultSelections.proposalId,
          processInstanceId: processInstances.id,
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
  const canCreate = await Promise.all(
    page.map(({ processInstanceId }) =>
      canCreateProjectsFromProposals({ user, processInstanceId }),
    ),
  );
  const lastRow = page.at(-1);
  const next =
    rows.length > limit && lastRow?.selectedAt
      ? encodeCursor<ProcessCursor>({
          value: lastRow.selectedAt,
          id: lastRow.processInstanceId,
        })
      : null;

  return {
    items: page.filter((_, index) => canCreate[index]),
    next,
  };
};

/** The id of the process's latest successful selection, in SQL. */
const latestSuccessfulResultId = (processInstanceId: AnyColumn): SQL =>
  sql`(${db
    .select({ id: latestResults.id })
    .from(latestResults)
    .where(
      and(
        eq(latestResults.processInstanceId, processInstanceId),
        eq(latestResults.success, true),
      ),
    )
    .orderBy(desc(latestResults.executedAt))
    .limit(1)})`;

/**
 * Whether the caller holds the decisions Admin bit on the profile, through a
 * role or a direct grant. Wider than the access check, which also applies a
 * profile's narrower role rows, so the create rule still decides.
 */
const administersDecisionsOf = ({
  user,
  profileId,
}: {
  user: AccessUser;
  profileId: AnyColumn;
}): SQL =>
  exists(
    db
      .select({ id: profileUsers.id })
      .from(profileUsers)
      .where(
        and(
          eq(profileUsers.profileId, profileId),
          eq(profileUsers.authUserId, user.id),
          or(
            exists(
              db
                .select({ id: profileUserToAccessRoles.accessRoleId })
                .from(profileUserToAccessRoles)
                .innerJoin(
                  accessRolePermissionsOnAccessZones,
                  eq(
                    accessRolePermissionsOnAccessZones.accessRoleId,
                    profileUserToAccessRoles.accessRoleId,
                  ),
                )
                .innerJoin(
                  accessZones,
                  eq(
                    accessZones.id,
                    accessRolePermissionsOnAccessZones.accessZoneId,
                  ),
                )
                .where(
                  and(
                    eq(profileUserToAccessRoles.profileUserId, profileUsers.id),
                    eq(accessZones.name, 'decisions'),
                    sql`(${accessRolePermissionsOnAccessZones.permission} & ${permission.ADMIN}) <> 0`,
                    or(
                      isNull(accessRolePermissionsOnAccessZones.profileId),
                      eq(
                        accessRolePermissionsOnAccessZones.profileId,
                        profileId,
                      ),
                    ),
                  ),
                ),
            ),
            exists(
              db
                .select({ id: profileUserPermissionsOnAccessZones.id })
                .from(profileUserPermissionsOnAccessZones)
                .innerJoin(
                  accessZones,
                  eq(
                    accessZones.id,
                    profileUserPermissionsOnAccessZones.accessZoneId,
                  ),
                )
                .where(
                  and(
                    eq(
                      profileUserPermissionsOnAccessZones.profileUserId,
                      profileUsers.id,
                    ),
                    eq(accessZones.name, 'decisions'),
                    sql`(${profileUserPermissionsOnAccessZones.permission} & ${permission.ADMIN}) <> 0`,
                  ),
                ),
            ),
          ),
        ),
      ),
  );
