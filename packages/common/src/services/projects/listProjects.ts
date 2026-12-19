import {
  type SQL,
  and,
  db,
  eq,
  exists,
  inArray,
  isNotNull,
  sql,
} from '@op/db/client';
import {
  organizationUsers,
  organizations,
  profileStewards,
  type projects,
} from '@op/db/schema';

import {
  type Paginated,
  ValidationError,
  decodeCursor,
  encodeCursor,
  getCursorCondition,
} from '../../utils';
import type { AccessUser } from '../access';
import { type Project, projectReadShape, toProject } from './projectRead';
import { currentProjectStatus } from './projectStatus';
import { type ListProjectsInput, isProjectStatus } from './schemas';

type ProjectCursor = { value: string; id: string };

/**
 * Projects newest first, optionally only those of one or more stewards or
 * with one of some statuses. Each project lists its accepted stewards only,
 * and the filters count accepted links only.
 */
export const listProjects = async ({
  user,
  cursor,
  limit,
  stewardProfileId,
  stewardedByCallerOrganizations,
  statuses,
}: ListProjectsInput & { user: AccessUser }): Promise<Paginated<Project>> => {
  const invalidStatus = statuses?.find((status) => !isProjectStatus(status));

  if (invalidStatus !== undefined) {
    throw new ValidationError(`Unknown project status: ${invalidStatus}`, {
      statuses: 'Must be project statuses',
    });
  }

  const decodedCursor = cursor ? decodeCursor<ProjectCursor>(cursor) : null;

  const rows = await db.query.projects.findMany({
    ...projectReadShape,
    with: {
      ...projectReadShape.with,
      stewards: {
        ...projectReadShape.with.stewards,
        where: { acceptedAt: { isNotNull: true } },
      },
    },
    where: {
      // `table` is the aliased base table of the relational query.
      RAW: (table) =>
        and(
          decodedCursor
            ? getCursorCondition({
                column: table.createdAt,
                tieBreakerColumn: table.id,
                cursor: decodedCursor,
                direction: 'desc',
              })
            : undefined,
          stewardProfileId
            ? isStewardedBy({ project: table, stewardProfileId })
            : undefined,
          stewardedByCallerOrganizations
            ? isStewardedByOrganizationOf({ project: table, user })
            : undefined,
          statuses
            ? inArray(currentProjectStatus(table.profileId), statuses)
            : undefined,
        ) ?? sql`true`,
    },
    orderBy: { createdAt: 'desc', id: 'desc' },
    limit: limit + 1,
  });

  const items = rows.slice(0, limit);
  const lastItem = items.at(-1);
  const next =
    rows.length > limit && lastItem?.createdAt != null
      ? encodeCursor<ProjectCursor>({
          value: lastItem.createdAt,
          id: lastItem.id,
        })
      : null;

  return { items: items.map(toProject), next };
};

const isStewardedBy = ({
  project,
  stewardProfileId,
}: {
  project: typeof projects;
  stewardProfileId: string;
}): SQL =>
  exists(
    db
      .select({ id: profileStewards.id })
      .from(profileStewards)
      .where(
        and(
          eq(profileStewards.profileId, project.profileId),
          eq(profileStewards.stewardProfileId, stewardProfileId),
          isNotNull(profileStewards.acceptedAt),
        ),
      ),
  );

const isStewardedByOrganizationOf = ({
  project,
  user,
}: {
  project: typeof projects;
  user: AccessUser;
}): SQL =>
  exists(
    db
      .select({ id: profileStewards.id })
      .from(profileStewards)
      .innerJoin(
        organizations,
        eq(organizations.profileId, profileStewards.stewardProfileId),
      )
      .innerJoin(
        organizationUsers,
        eq(organizationUsers.organizationId, organizations.id),
      )
      .where(
        and(
          eq(profileStewards.profileId, project.profileId),
          isNotNull(profileStewards.acceptedAt),
          eq(organizationUsers.authUserId, user.id),
        ),
      ),
  );
