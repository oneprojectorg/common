import {
  type AnyColumn,
  type SQL,
  and,
  asc,
  count,
  db,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  notExists,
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
  profileStatusUpdates,
  profiles,
  profileStewards,
  projectProposals,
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
import {
  type ProjectProposalSummary,
  getProjectProposalSummaries,
} from './projectProposalSummaries';
import { type Project, projectReadShape, toProject } from './projectRead';
import { currentProjectStatus, projectPhasePosition } from './projectStatus';
import {
  ARCHIVED_PROJECT_STATUS,
  type ListProjectsInput,
  PROJECT_LIST_ORDERS,
  type ProjectFilters,
  type ProjectListOrder,
} from './schemas';
import { isLiveStewardLink } from './stewardLinks';

type ListedProject = Project & {
  /** When the newest update was posted. Null when the project has none. */
  lastUpdatedAt: string | null;
  /** How many proposals the project was made from. 0 from scratch. */
  proposalCount: number;
} & ProjectProposalSummary;

const projectCursorSchema = z.object({
  orderBy: z.enum(PROJECT_LIST_ORDERS),
  value: z.string(),
  id: z.uuid(),
});

type ProjectCursor = z.infer<typeof projectCursorSchema>;

/**
 * Projects in one of the list orders, optionally only those of one or more
 * stewards, those the caller follows, those with one of some statuses or
 * status kinds, or those of some decision processes the caller may read. Each
 * project lists its accepted stewards only, and the filters count accepted
 * links only. `total` counts every match, not the page.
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
  const matchesFilters = await resolveProjectFilter({ user, filters });
  const decodedCursor = cursor
    ? decodeProjectCursor({ cursor, orderBy })
    : null;
  const { direction, type } = PROJECT_ORDERS[orderBy];
  const sortDirection = direction === 'asc' ? asc : desc;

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
        proposalCount: (table) =>
          projectProposalCount(table.id).as('proposal_count'),
        orderValue: (table) =>
          sql<
            string | null
          >`(${projectOrderValue({ project: table, orderBy })})::text`.as(
            'order_value',
          ),
      },
      where: {
        // `table` is the aliased base table of the relational query.
        RAW: (table) =>
          and(
            decodedCursor
              ? sql`(${projectOrderValue({ project: table, orderBy })}, ${table.id}) ${sql.raw(direction === 'asc' ? '>' : '<')} (${decodedCursor.value}::${sql.raw(type)}, ${decodedCursor.id}::uuid)`
              : undefined,
            matchesFilters(table),
          ) ?? sql`true`,
      },
      orderBy: (table) => [
        sortDirection(projectOrderValue({ project: table, orderBy })),
        sortDirection(table.id),
      ],
      limit: limit + 1,
    }),
    db
      .select({ total: count() })
      .from(projects)
      .where(matchesFilters(projects)),
  ]);

  const items = rows.slice(0, limit);
  const summaries = await getProjectProposalSummaries({
    projectIds: items
      .filter(({ proposalCount }) => proposalCount > 0)
      .map(({ id }) => id),
  });
  const lastItem = items.at(-1);
  const next =
    rows.length > limit && lastItem && lastItem.orderValue != null
      ? encodeCursor<ProjectCursor>({
          orderBy,
          value: lastItem.orderValue,
          id: lastItem.id,
        })
      : null;

  return {
    items: items.map((row) => ({
      ...toProject(row),
      lastUpdatedAt: row.lastUpdatedAt,
      proposalCount: row.proposalCount,
      amount: summaries.get(row.id)?.amount ?? null,
      categories: summaries.get(row.id)?.categories ?? [],
    })),
    next,
    total: countRow?.total ?? 0,
  };
};

/**
 * Asserts the caller may read each decision process the filters name, and
 * returns the condition of every filter, for the list, its total, its
 * stewards and its status counts.
 */
export const resolveProjectFilter = async ({
  user,
  filters,
}: {
  user: AccessUser;
  filters: ProjectFilters;
}): Promise<(project: typeof projects) => SQL | undefined> => {
  if (filters.processInstanceIds) {
    await assertProcessInstancesReadAccess({
      user,
      processInstanceIds: filters.processInstanceIds,
    });
  }

  // The profile the Follow button writes the relationship from.
  const followerProfileId = filters.followedByCaller
    ? await getCurrentProfileId(user.id)
    : undefined;

  return (project) =>
    projectFilterCondition({ project, user, followerProfileId, ...filters });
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
}: ProjectFilters & {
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

/** How each order sorts, and the SQL type of its cursor value. */
const PROJECT_ORDERS: Record<
  ProjectListOrder,
  {
    direction: 'asc' | 'desc';
    type: 'timestamptz' | 'int' | 'text' | 'date';
  }
> = {
  created: { direction: 'desc', type: 'timestamptz' },
  lastUpdated: { direction: 'desc', type: 'timestamptz' },
  status: { direction: 'asc', type: 'int' },
  name: { direction: 'asc', type: 'text' },
  nextUpdateDue: { direction: 'asc', type: 'date' },
};

/** The value the list orders by, in SQL. The id breaks a tie. */
const projectOrderValue = ({
  project,
  orderBy,
}: {
  project: typeof projects;
  orderBy: ProjectListOrder;
}): SQL | AnyColumn => {
  switch (orderBy) {
    case 'lastUpdated':
      return sql`coalesce(${projectLastUpdatedAt(project.profileId)}, ${project.createdAt})`;
    case 'status':
      return projectPhasePosition({
        profileId: project.profileId,
        processInstanceId: project.processInstanceId,
      });
    case 'name':
      return sql`lower((select ${profiles.name} from ${profiles} where ${profiles.id} = ${project.profileId}))`;
    case 'created':
      return project.createdAt;
    case 'nextUpdateDue':
      // A project that owes no update sorts after every date.
      return sql`coalesce(${project.nextUpdateDueOn}, 'infinity'::date)`;
  }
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
 * A reply is not an update, a post with an active moderation flag is
 * hidden from the feed, and the reason of an archive shows as the archive
 * line, not as an update.
 */
export const projectLastUpdatedAt = (
  profileId: AnyColumn,
): SQL<string | null> =>
  sql<string | null>`(${db
    .select({ createdAt: posts.createdAt })
    .from(postsToProfiles)
    .innerJoin(posts, eq(posts.id, postsToProfiles.postId))
    .where(
      and(
        eq(postsToProfiles.profileId, profileId),
        isNull(posts.parentPostId),
        noActiveModerationFlag('post', posts.id),
        notExists(
          db
            .select({ id: profileStatusUpdates.id })
            .from(profileStatusUpdates)
            .where(
              and(
                eq(profileStatusUpdates.postId, posts.id),
                eq(profileStatusUpdates.status, ARCHIVED_PROJECT_STATUS),
              ),
            ),
        ),
      ),
    )
    .orderBy(desc(posts.createdAt))
    .limit(1)})`;

/** How many proposals the project links, in SQL. */
const projectProposalCount = (projectId: AnyColumn): SQL<number> =>
  sql<number>`(${db
    .select({ total: count() })
    .from(projectProposals)
    .where(eq(projectProposals.projectId, projectId))})::int`;
