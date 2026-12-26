import { and, db, desc, eq, inArray, isNull } from '@op/db/client';
import { type Profile, profileStewards, projects } from '@op/db/schema';

import {
  type Paginated,
  decodeCursor,
  encodeCursor,
  getCursorCondition,
} from '../../utils';
import type { AccessUser } from '../access';
import { getCreatableOrganizationProfileIds } from './projectProposalAccess';
import type { ListStewardshipAsksInput } from './schemas';
import { isLiveStewardLink } from './stewardLinks';

type StewardshipAskProfile = {
  id: string;
  name: string;
  slug: string;
  type: Profile['type'];
  avatarImage: { id: string; name: string | null; metadata: unknown } | null;
};

type StewardshipAsk = {
  id: string;
  project: { id: string; name: string; slug: string };
  /** The organization that is asked to steward the project. */
  stewardProfile: StewardshipAskProfile;
  /**
   * The organization that asks: the project's first accepted steward, else the
   * organization that runs its process. Null when there is neither.
   */
  askerOrganization: StewardshipAskProfile | null;
  askedAt: string | null;
};

type StewardshipAskCursor = { value: string; id: string };

/**
 * The pending asks to steward a project that the caller may answer: those to
 * an organization in which the caller may accept or decline, newest first.
 */
export const listStewardshipAsks = async ({
  user,
  cursor,
  limit,
}: ListStewardshipAsksInput & { user: AccessUser }): Promise<
  Paginated<StewardshipAsk>
> => {
  const answerableProfileIds = await getCreatableOrganizationProfileIds({
    user,
  });

  if (answerableProfileIds.size === 0) {
    return { items: [], next: null };
  }

  const decodedCursor = cursor
    ? decodeCursor<StewardshipAskCursor>(cursor)
    : undefined;

  const rows = await db
    .select({ id: profileStewards.id, createdAt: profileStewards.createdAt })
    .from(profileStewards)
    .innerJoin(projects, eq(projects.profileId, profileStewards.profileId))
    .where(
      and(
        inArray(profileStewards.stewardProfileId, [...answerableProfileIds]),
        isNull(profileStewards.acceptedAt),
        isLiveStewardLink(profileStewards),
        getCursorCondition({
          column: profileStewards.createdAt,
          tieBreakerColumn: profileStewards.id,
          cursor: decodedCursor,
          direction: 'desc',
        }),
      ),
    )
    .orderBy(desc(profileStewards.createdAt), desc(profileStewards.id))
    .limit(limit + 1);

  const page = rows.slice(0, limit);
  const asks = await getStewardshipAsks(page.map(({ id }) => id));
  const lastRow = page.at(-1);
  const next =
    rows.length > limit && lastRow?.createdAt
      ? encodeCursor<StewardshipAskCursor>({
          value: lastRow.createdAt,
          id: lastRow.id,
        })
      : null;

  return {
    items: page.flatMap(({ id }) => asks.get(id) ?? []),
    next,
  };
};

const askProfileShape = {
  columns: { id: true, name: true, slug: true, type: true },
  with: {
    avatarImage: { columns: { id: true, name: true, metadata: true } },
  },
} as const;

const getStewardshipAsks = async (
  ids: string[],
): Promise<Map<string, StewardshipAsk>> => {
  if (ids.length === 0) {
    return new Map();
  }

  const links = await db.query.profileStewards.findMany({
    where: { id: { in: ids } },
    columns: { id: true, createdAt: true },
    with: {
      profile: {
        columns: { name: true, slug: true },
        with: {
          project: {
            columns: { id: true },
            with: {
              stewards: {
                where: { acceptedAt: { isNotNull: true } },
                columns: {},
                with: { stewardProfile: askProfileShape },
                orderBy: { acceptedAt: 'asc', createdAt: 'asc', id: 'asc' },
                limit: 1,
              },
              processInstance: {
                columns: {},
                with: { owner: askProfileShape },
              },
            },
          },
        },
      },
      stewardProfile: askProfileShape,
    },
  });

  return new Map(
    links.flatMap(({ id, createdAt, profile, stewardProfile }) =>
      profile.project
        ? [
            [
              id,
              {
                id,
                project: {
                  id: profile.project.id,
                  name: profile.name,
                  slug: profile.slug,
                },
                stewardProfile,
                askerOrganization:
                  profile.project.stewards[0]?.stewardProfile ??
                  profile.project.processInstance?.owner ??
                  null,
                askedAt: createdAt,
              },
            ] as const,
          ]
        : [],
    ),
  );
};
