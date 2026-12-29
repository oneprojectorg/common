import {
  type AnyColumn,
  type SQL,
  and,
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
  decisionProcessResults,
  profileUserPermissionsOnAccessZones,
  profileUserToAccessRoles,
  profileUsers,
  projectProposals,
} from '@op/db/schema';
import { permission } from 'access-zones';
import { alias } from 'drizzle-orm/pg-core';

import type { AccessUser } from '../access';
import { notSuperseded } from '../decision/proposalSupersession';
import { canCreateProjectsFromProposals } from './projectProposalAccess';

const latestResults = alias(decisionProcessResults, 'latest_results');

/**
 * Whether a selected proposal is not a project yet, was not merged into
 * another, and is in a process whose decisions the caller administers. The
 * database part of the create rule; {@link filterByProposalProjectAccess}
 * applies the rest.
 */
export const isUnconvertedSelection = ({
  user,
  proposalId,
  processInstanceId,
  processProfileId,
}: {
  user: AccessUser;
  proposalId: AnyColumn;
  processInstanceId: AnyColumn;
  processProfileId: AnyColumn;
}): SQL =>
  and(
    administersDecisionsOf({ user, profileId: processProfileId }),
    notExists(
      db
        .select({ id: projectProposals.id })
        .from(projectProposals)
        .where(eq(projectProposals.proposalId, proposalId)),
    ),
    notSuperseded({ proposalId, processInstanceId }),
  )!;

/**
 * The rows whose process passes the create rule of
 * `projects.createFromProposals`, in their order. Checks each process once.
 */
export const filterByProposalProjectAccess = async <
  T extends { processInstanceId: string },
>({
  user,
  rows,
}: {
  user: AccessUser;
  rows: T[];
}): Promise<T[]> => {
  const processInstanceIds = [
    ...new Set(rows.map(({ processInstanceId }) => processInstanceId)),
  ];
  const canCreate = await Promise.all(
    processInstanceIds.map((processInstanceId) =>
      canCreateProjectsFromProposals({ user, processInstanceId }),
    ),
  );
  const creatableIds = new Set(
    processInstanceIds.filter((_, index) => canCreate[index]),
  );

  return rows.filter(({ processInstanceId }) =>
    creatableIds.has(processInstanceId),
  );
};

/** The id of the process's latest successful selection, in SQL. */
export const latestSuccessfulResultId = (processInstanceId: AnyColumn): SQL =>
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
