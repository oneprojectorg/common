import { and, asc, count, db, desc, eq, ne, sql } from '@op/db/client';
import {
  type Profile,
  ProfileRelationshipType,
  profileRelationships,
  profiles,
} from '@op/db/schema';

import {
  NotFoundError,
  type Paginated,
  decodeCursor,
  encodeCursor,
} from '../../utils';
import { type AccessUser, getCurrentProfileId } from '../access';
import type { ListProjectFollowersInput } from './schemas';

type ProjectFollower = {
  id: string;
  name: string;
  slug: string;
  type: Profile['type'];
  bio: string | null;
  avatarImage: { id: string; name: string | null; metadata: unknown } | null;
};

type ProjectFollowerCursor = { isViewer: boolean; name: string; id: string };

/**
 * The people and organizations that follow a project: the caller's acting
 * profile first when it follows, then the others by name. `total` counts
 * every follower. Every caller that the procedure tier admits may read it, as
 * `getProject`.
 */
export const listProjectFollowers = async ({
  user,
  projectId,
  cursor,
  limit,
}: ListProjectFollowersInput & { user: AccessUser }): Promise<
  Paginated<ProjectFollower> & { total: number }
> => {
  const [project, viewerProfileId] = await Promise.all([
    db.query.projects.findFirst({
      where: { id: projectId },
      columns: { profileId: true },
    }),
    getCurrentProfileId(user.id),
  ]);

  if (!project) {
    throw new NotFoundError('Project', projectId);
  }

  const isFollower = and(
    eq(profileRelationships.targetProfileId, project.profileId),
    eq(
      profileRelationships.relationshipType,
      ProfileRelationshipType.FOLLOWING,
    ),
    sql`${profileRelationships.pending} is not true`,
  );
  const isViewer = sql<boolean>`${profiles.id} = ${viewerProfileId}`;
  const decodedCursor = cursor
    ? decodeCursor<ProjectFollowerCursor>(cursor)
    : null;

  const [rows, [totalRow]] = await Promise.all([
    db
      .select({ id: profiles.id, name: profiles.name, isViewer })
      .from(profileRelationships)
      .innerJoin(
        profiles,
        eq(profiles.id, profileRelationships.sourceProfileId),
      )
      .where(
        and(
          isFollower,
          getAfterCursorFilter({ decodedCursor, viewerProfileId }),
        ),
      )
      .orderBy(desc(isViewer), asc(profiles.name), asc(profiles.id))
      .limit(limit + 1),
    db
      .select({ total: count() })
      .from(profileRelationships)
      .innerJoin(
        profiles,
        eq(profiles.id, profileRelationships.sourceProfileId),
      )
      .where(isFollower),
  ]);

  const page = rows.slice(0, limit);
  const followers =
    page.length > 0
      ? await db.query.profiles.findMany({
          where: { id: { in: page.map(({ id }) => id) } },
          columns: { id: true, name: true, slug: true, type: true, bio: true },
          with: {
            avatarImage: { columns: { id: true, name: true, metadata: true } },
          },
        })
      : [];
  const followersById = new Map(
    followers.map((follower) => [follower.id, follower]),
  );

  const lastRow = page.at(-1);
  const next =
    rows.length > limit && lastRow
      ? encodeCursor<ProjectFollowerCursor>({
          isViewer: lastRow.isViewer,
          name: lastRow.name,
          id: lastRow.id,
        })
      : null;

  return {
    items: page.flatMap(({ id }) => followersById.get(id) ?? []),
    next,
    total: totalRow?.total ?? 0,
  };
};

/** The rows after the cursor in the list order: the viewer, then by name and id. */
const getAfterCursorFilter = ({
  decodedCursor,
  viewerProfileId,
}: {
  decodedCursor: ProjectFollowerCursor | null;
  viewerProfileId: string;
}) => {
  if (!decodedCursor) {
    return undefined;
  }

  const isNotViewer = ne(profiles.id, viewerProfileId);

  return decodedCursor.isViewer
    ? isNotViewer
    : and(
        isNotViewer,
        sql`(${profiles.name}, ${profiles.id}) > (${decodedCursor.name}, ${decodedCursor.id}::uuid)`,
      );
};
