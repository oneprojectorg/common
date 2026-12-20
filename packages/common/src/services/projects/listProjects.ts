import {
  type AnyColumn,
  type SQL,
  and,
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
  type projects,
} from '@op/db/schema';
import { permission } from 'access-zones';

import {
  NotFoundError,
  type Paginated,
  decodeCursor,
  encodeCursor,
  getCursorCondition,
} from '../../utils';
import { type AccessUser, getCurrentProfileId } from '../access';
import { assertProfileAccess } from '../assert';
import { noActiveModerationFlag } from '../moderation/moderationVisibility';
import { type Project, projectReadShape, toProject } from './projectRead';
import { currentProjectStatus } from './projectStatus';
import type { ListProjectsInput } from './schemas';
import { isLiveStewardLink } from './stewardLinks';

type ProjectCursor = { value: string; id: string };

type ListedProject = Project & {
  /** When the newest update was posted. Null when the project has none. */
  lastUpdatedAt: string | null;
};

/**
 * Projects newest first, optionally only those of one or more stewards, those
 * the caller follows, those with one of some statuses or status kinds, or those of some
 * decision processes the caller may read. Each project lists
 * its accepted stewards only, and the filters count accepted links only.
 */
export const listProjects = async ({
  user,
  cursor,
  limit,
  stewardProfileId,
  stewardedByCallerOrganizations,
  followedByCaller,
  statuses,
  statusKinds,
  processInstanceIds,
}: ListProjectsInput & { user: AccessUser }): Promise<
  Paginated<ListedProject>
> => {
  if (processInstanceIds) {
    await assertProcessInstancesReadAccess({ user, processInstanceIds });
  }

  const decodedCursor = cursor ? decodeCursor<ProjectCursor>(cursor) : null;
  // The profile the Follow button writes the relationship from.
  const followerProfileId = followedByCaller
    ? await getCurrentProfileId(user.id)
    : undefined;

  const rows = await db.query.projects.findMany({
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
          followerProfileId
            ? isFollowedBy({ project: table, followerProfileId })
            : undefined,
          statuses
            ? inArray(
                sql`${currentProjectStatus({ profileId: table.profileId, processInstanceId: table.processInstanceId })} ->> 'id'`,
                statuses,
              )
            : undefined,
          statusKinds
            ? inArray(
                sql`${currentProjectStatus({ profileId: table.profileId, processInstanceId: table.processInstanceId })} ->> 'kind'`,
                statusKinds,
              )
            : undefined,
          processInstanceIds
            ? inArray(table.processInstanceId, processInstanceIds)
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

  return {
    items: items.map((row) => ({
      ...toProject(row),
      lastUpdatedAt: row.lastUpdatedAt,
    })),
    next,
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
