import {
  type AnyColumn,
  type SQL,
  and,
  count,
  db,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
} from '@op/db/client';
import {
  ProfileRelationshipType,
  organizationUsers,
  organizations,
  posts,
  postsToProfiles,
  profileRelationships,
  profileStewards,
  projects,
} from '@op/db/schema';
import { permission } from 'access-zones';
import { z } from 'zod';

import {
  NotFoundError,
  type Paginated,
  ValidationError,
  decodeCursor,
  encodeCursor,
} from '../../utils';
import { type AccessUser, getCurrentProfileId } from '../access';
import { assertProfileAccess } from '../assert';
import { noActiveModerationFlag } from '../moderation/moderationVisibility';
import { type Project, projectReadShape, toProject } from './projectRead';
import { currentProjectStatus } from './projectStatus';
import {
  type ListProjectsInput,
  PROJECT_LIST_ORDERS,
  type ProjectListOrder,
} from './schemas';
import { isLiveStewardLink } from './stewardLinks';

type ListedProject = Project & {
  /** When the newest update was posted. Null when the project has none. */
  lastUpdatedAt: string | null;
};

const projectCursorSchema = z.object({
  orderBy: z.enum(PROJECT_LIST_ORDERS),
  value: z.string(),
  id: z.uuid(),
});

type ProjectCursor = z.infer<typeof projectCursorSchema>;

/**
 * Projects newest first, by creation or by the newest update, optionally only
 * those of one or more stewards, those the caller follows, those with one of
 * some statuses or status kinds, or those of some decision processes the
 * caller may read. Each project lists its accepted stewards only, and the
 * filters count accepted links only. `total` counts every match, not the page.
 */
export const listProjects = async ({
  user,
  cursor,
  limit,
  orderBy = 'created',
  ...filters
}: ListProjectsInput & { user: AccessUser }): Promise<
  Paginated<ListedProject> & { total: number }
> => {
  if (filters.processInstanceIds) {
    await assertProcessInstancesReadAccess({
      user,
      processInstanceIds: filters.processInstanceIds,
    });
  }

  const decodedCursor = cursor
    ? decodeProjectCursor({ cursor, orderBy })
    : null;
  // The profile the Follow button writes the relationship from.
  const followerProfileId = filters.followedByCaller
    ? await getCurrentProfileId(user.id)
    : undefined;
  const matchesFilters = (project: typeof projects) =>
    projectFilterCondition({ project, user, followerProfileId, ...filters });

  const [rows, [countRow]] = await Promise.all([
    db.query.projects.findMany({
      ...projectReadShape,
      with: {
        ...projectReadShape.with,
        stewards: {
          ...projectReadShape.with.stewards,
          where: { acceptedAt: { isNotNull: true } },
        },
      },
      extras: {
        ...projectReadShape.extras,
        lastUpdatedAt: (table) =>
          projectLastUpdatedAt(table.profileId).as('last_updated_at'),
      },
      where: {
        // `table` is the aliased base table of the relational query.
        RAW: (table) =>
          and(
            decodedCursor
              ? sql`(${projectOrderValue({ project: table, orderBy })}, ${table.id}) < (${decodedCursor.value}::timestamptz, ${decodedCursor.id}::uuid)`
              : undefined,
            matchesFilters(table),
          ) ?? sql`true`,
      },
      orderBy: (table) => [
        desc(projectOrderValue({ project: table, orderBy })),
        desc(table.id),
      ],
      limit: limit + 1,
    }),
    db
      .select({ total: count() })
      .from(projects)
      .where(matchesFilters(projects)),
  ]);

  const items = rows.slice(0, limit);
  const lastItem = items.at(-1);
  const lastValue = getProjectOrderValue({ row: lastItem, orderBy });
  const next =
    rows.length > limit && lastItem && lastValue != null
      ? encodeCursor<ProjectCursor>({
          orderBy,
          value: lastValue,
          id: lastItem.id,
        })
      : null;

  return {
    items: items.map((row) => ({
      ...toProject(row),
      lastUpdatedAt: row.lastUpdatedAt,
    })),
    next,
    total: countRow?.total ?? 0,
  };
};

/**
 * Asserts the caller may read each decision process the way its results are
 * read: `decisions: READ` on the process's own profile, the public grant
 * included. No organization fallback.
 */
export const assertProcessInstancesReadAccess = async ({
  user,
  processInstanceIds,
}: {
  user: AccessUser;
  processInstanceIds: string[];
}): Promise<void> => {
  const instances = await db.query.processInstances.findMany({
    where: { id: { in: processInstanceIds } },
    columns: { id: true, profileId: true },
  });

  await Promise.all(
    [...new Set(processInstanceIds)].map(async (processInstanceId) => {
      const profileId = instances.find(
        (instance) => instance.id === processInstanceId,
      )?.profileId;

      if (!profileId) {
        throw new NotFoundError('Process instance', processInstanceId);
      }

      await assertProfileAccess({
        user,
        profileId,
        permissions: { decisions: permission.READ },
      });
    }),
  );
};

/** A cursor made for another order fails: its position means nothing here. */
const decodeProjectCursor = ({
  cursor,
  orderBy,
}: {
  cursor: string;
  orderBy: ProjectListOrder;
}): ProjectCursor => {
  const parsed = projectCursorSchema.safeParse(decodeCursor<unknown>(cursor));

  if (!parsed.success || parsed.data.orderBy !== orderBy) {
    throw new ValidationError(`The cursor is not one for the ${orderBy} order`);
  }

  return parsed.data;
};

/** The conditions of every filter of the list, for its page and its total. */
const projectFilterCondition = ({
  project,
  user,
  followerProfileId,
  stewardProfileId,
  stewardedByCallerOrganizations,
  statuses,
  statusKinds,
  processInstanceIds,
}: Omit<ListProjectsInput, 'cursor' | 'limit' | 'orderBy'> & {
  project: typeof projects;
  user: AccessUser;
  followerProfileId?: string;
}): SQL | undefined =>
  and(
    stewardProfileId ? isStewardedBy({ project, stewardProfileId }) : undefined,
    stewardedByCallerOrganizations
      ? isStewardedByOrganizationOf({ project, user })
      : undefined,
    followerProfileId
      ? isFollowedBy({ project, followerProfileId })
      : undefined,
    statuses
      ? inArray(
          sql`${currentProjectStatus({ profileId: project.profileId, processInstanceId: project.processInstanceId })} ->> 'id'`,
          statuses,
        )
      : undefined,
    statusKinds
      ? inArray(
          sql`${currentProjectStatus({ profileId: project.profileId, processInstanceId: project.processInstanceId })} ->> 'kind'`,
          statusKinds,
        )
      : undefined,
    processInstanceIds
      ? inArray(project.processInstanceId, processInstanceIds)
      : undefined,
  );

/** The value the list orders by, in SQL. */
const projectOrderValue = ({
  project,
  orderBy,
}: {
  project: typeof projects;
  orderBy: ProjectListOrder;
}): SQL | AnyColumn =>
  orderBy === 'lastUpdated'
    ? sql`coalesce(${projectLastUpdatedAt(project.profileId)}, ${project.createdAt})`
    : project.createdAt;

/** The same value as `projectOrderValue`, read from a listed row. */
const getProjectOrderValue = ({
  row,
  orderBy,
}: {
  row?: { createdAt: string | null; lastUpdatedAt: string | null };
  orderBy: ProjectListOrder;
}): string | null => {
  if (!row) {
    return null;
  }
  return orderBy === 'lastUpdated'
    ? (row.lastUpdatedAt ?? row.createdAt)
    : row.createdAt;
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
          isLiveStewardLink(profileStewards),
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
          isLiveStewardLink(profileStewards),
          eq(organizationUsers.authUserId, user.id),
        ),
      ),
  );

// A pending follow is a request, not a follow, so it does not count.
const isFollowedBy = ({
  project,
  followerProfileId,
}: {
  project: typeof projects;
  followerProfileId: string;
}): SQL =>
  exists(
    db
      .select({ id: profileRelationships.id })
      .from(profileRelationships)
      .where(
        and(
          eq(profileRelationships.sourceProfileId, followerProfileId),
          eq(profileRelationships.targetProfileId, project.profileId),
          eq(
            profileRelationships.relationshipType,
            ProfileRelationshipType.FOLLOWING,
          ),
          or(
            isNull(profileRelationships.pending),
            eq(profileRelationships.pending, false),
          ),
        ),
      ),
  );

/**
 * When the newest top-level post on the project's profile was made, in SQL.
 * A reply is not an update, and a post with an active moderation flag is
 * hidden from the feed.
 */
const projectLastUpdatedAt = (profileId: AnyColumn): SQL<string | null> =>
  sql<string | null>`(${db
    .select({ createdAt: posts.createdAt })
    .from(postsToProfiles)
    .innerJoin(posts, eq(posts.id, postsToProfiles.postId))
    .where(
      and(
        eq(postsToProfiles.profileId, profileId),
        isNull(posts.parentPostId),
        noActiveModerationFlag('post', posts.id),
      ),
    )
    .orderBy(desc(posts.createdAt))
    .limit(1)})`;
