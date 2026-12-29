import { and, asc, db, eq, exists, isNotNull, sql } from '@op/db/client';
import { type Profile, profileStewards, projects } from '@op/db/schema';
import { z } from 'zod';

import {
  type Paginated,
  ValidationError,
  decodeCursor,
  encodeCursor,
} from '../../utils';
import type { AccessUser } from '../access';
import { resolveProjectFilter } from './listProjects';
import type { ListProjectStewardsInput } from './schemas';
import { isLiveStewardLink } from './stewardLinks';

type ProjectStewardProfile = {
  id: string;
  name: string;
  slug: string;
  type: Profile['type'];
  avatarImage: { id: string; name: string | null; metadata: unknown } | null;
};

const stewardCursorSchema = z.object({ value: z.string(), id: z.uuid() });

type StewardCursor = z.infer<typeof stewardCursorSchema>;

/**
 * The profiles that steward at least one project that matches the filters,
 * A to Z. Only accepted, live steward links count, as in the list.
 */
export const listProjectStewards = async ({
  user,
  cursor,
  limit,
  ...filters
}: ListProjectStewardsInput & { user: AccessUser }): Promise<
  Paginated<ProjectStewardProfile>
> => {
  const matchesFilters = await resolveProjectFilter({ user, filters });
  const decodedCursor = cursor ? decodeStewardCursor(cursor) : null;

  const rows = await db.query.profiles.findMany({
    columns: { id: true, name: true, slug: true, type: true },
    with: {
      avatarImage: { columns: { id: true, name: true, metadata: true } },
    },
    extras: {
      sortName: (table) => sql<string>`lower(${table.name})`.as('sort_name'),
    },
    where: {
      RAW: (table) =>
        and(
          exists(
            db
              .select({ id: profileStewards.id })
              .from(profileStewards)
              .innerJoin(
                projects,
                eq(projects.profileId, profileStewards.profileId),
              )
              .where(
                and(
                  eq(profileStewards.stewardProfileId, table.id),
                  isNotNull(profileStewards.acceptedAt),
                  isLiveStewardLink(profileStewards),
                  matchesFilters(projects),
                ),
              ),
          ),
          decodedCursor
            ? sql`(lower(${table.name}), ${table.id}) > (${decodedCursor.value}::text, ${decodedCursor.id}::uuid)`
            : undefined,
        ) ?? sql`true`,
    },
    orderBy: (table) => [asc(sql`lower(${table.name})`), asc(table.id)],
    limit: limit + 1,
  });

  const items = rows.slice(0, limit);
  const lastItem = items.at(-1);

  return {
    items,
    next:
      rows.length > limit && lastItem
        ? encodeCursor<StewardCursor>({
            value: lastItem.sortName,
            id: lastItem.id,
          })
        : null,
  };
};

const decodeStewardCursor = (cursor: string): StewardCursor => {
  const parsed = stewardCursorSchema.safeParse(decodeCursor<unknown>(cursor));

  if (!parsed.success) {
    throw new ValidationError('The cursor is not one for the stewards list');
  }

  return parsed.data;
};
