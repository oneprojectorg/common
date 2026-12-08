import {
  and,
  asc,
  db,
  eq,
  exists,
  inArray,
  isNull,
  notExists,
  sql,
} from '@op/db/client';
import {
  objectsInStorage,
  profileInvites,
  profileUsers,
  profiles,
  users,
} from '@op/db/schema';
import { alias, unionAll } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import {
  CommonError,
  decodeCursor,
  encodeCursor,
  excludeGlobalUsers,
} from '../../utils';
import type { Paginated } from '../../utils/pagination';
import { prepareDecisionPermissionHolders } from './getProfileIdsWithDecisionPermission';
import {
  isPhaseInviteeAccount,
  selectPhaseMemberStatus,
  toIsoString,
} from './phaseInvitees';
import type { PhaseInvitee, PhaseInviteeCounts } from './schemas/phaseInvitees';

type PhasePeopleScope = {
  phaseProfileId: string;
  decisionProfileId: string;
  /** The actions of the phase: who holds one on the decision is a participant. */
  actionBits: number;
};

const INVITED_SECTION = 0;
const PARTICIPANT_SECTION = 1;

const olderMembers = alias(profileUsers, 'older_members');
const phaseMembers = alias(profileUsers, 'listed_phase_members');
const phaseMemberUsers = alias(users, 'listed_phase_member_users');
const participantUsers = alias(users, 'participant_users');

// The sort timestamp travels as text: a JS Date drops its microseconds.
const cursorSchema = z.object({
  section: z.number().int(),
  sortAt: z.string(),
  id: z.uuid(),
});

type PhasePeopleCursor = z.infer<typeof cursorSchema>;

/**
 * Everyone a phase lists, one row per person: its invite list oldest first
 * (section 0), then the people who hold an action of the phase on the decision
 * itself, longest joined first (section 1). An invitee who is also a
 * participant has `hidden` set on the invite-list row. Makes NO access check.
 *
 * Drizzle does not qualify a reference to these columns, so each has a name no
 * joined table holds.
 */
const buildPhasePeople = async ({
  phaseProfileId,
  decisionProfileId,
  actionBits,
}: PhasePeopleScope) => {
  // No phase is counted: the invite list of a phase is read on its own.
  const selectHolderProfileIds = await prepareDecisionPermissionHolders({
    decisionProfileId,
    permission: actionBits,
    phase: null,
  });
  const holders = db.$with('holder_profiles').as(selectHolderProfileIds());
  const selectHolders = () =>
    db.select({ profileId: holders.profileId }).from(holders);

  const { isJoined, reachedAt } = selectPhaseMemberStatus(decisionProfileId);

  const invitedMembers = db
    .select({
      section: sql<number>`${INVITED_SECTION}::int`.as('person_section'),
      rowId: sql<string>`${profileUsers.id}`.as('person_row_id'),
      authUserId: sql<string | null>`${profileUsers.authUserId}`.as(
        'person_auth_user_id',
      ),
      email: sql<string>`${users.email}::text`.as('person_email'),
      status: sql<
        PhaseInvitee['status']
      >`CASE WHEN ${isJoined} THEN 'joined' ELSE 'invited' END`.as(
        'person_status',
      ),
      reachedAt: sql<string>`${reachedAt}`.as('person_reached_at'),
      sortAt: sql<string>`${profileUsers.createdAt}`.as('person_sort_at'),
      hidden:
        sql<boolean>`coalesce(${inArray(users.profileId, selectHolders())}, false)`.as(
          'person_hidden',
        ),
    })
    .from(profileUsers)
    .innerJoin(users, eq(users.authUserId, profileUsers.authUserId))
    .where(
      and(eq(profileUsers.profileId, phaseProfileId), isPhaseInviteeAccount()),
    );

  const pendingInvites = db
    .select({
      section: sql<number>`${INVITED_SECTION}::int`.as('person_section'),
      rowId: sql<string>`${profileInvites.id}`.as('person_row_id'),
      authUserId: sql<string | null>`NULL::uuid`.as('person_auth_user_id'),
      email: sql<string>`${profileInvites.email}::text`.as('person_email'),
      status: sql<PhaseInvitee['status']>`'invited'`.as('person_status'),
      reachedAt: sql<string>`${profileInvites.createdAt}`.as(
        'person_reached_at',
      ),
      sortAt: sql<string>`${profileInvites.createdAt}`.as('person_sort_at'),
      hidden: sql<boolean>`${exists(
        db
          .select({ one: sql`1` })
          .from(participantUsers)
          .where(
            and(
              eq(sql`lower(${participantUsers.email})`, profileInvites.email),
              inArray(participantUsers.profileId, selectHolders()),
            ),
          ),
      )}`.as('person_hidden'),
    })
    .from(profileInvites)
    .where(
      and(
        eq(profileInvites.profileId, phaseProfileId),
        isNull(profileInvites.acceptedOn),
        // A member of the phase with this email is listed in its place.
        notExists(
          db
            .select({ one: sql`1` })
            .from(phaseMembers)
            .innerJoin(
              phaseMemberUsers,
              eq(phaseMemberUsers.authUserId, phaseMembers.authUserId),
            )
            .where(
              and(
                eq(phaseMembers.profileId, phaseProfileId),
                excludeGlobalUsers(phaseMembers.authUserId),
                eq(sql`lower(${phaseMemberUsers.email})`, profileInvites.email),
              ),
            ),
        ),
      ),
    );

  const participants = db
    .select({
      section: sql<number>`${PARTICIPANT_SECTION}::int`.as('person_section'),
      rowId: sql<string>`${profileUsers.id}`.as('person_row_id'),
      authUserId: sql<string | null>`${profileUsers.authUserId}`.as(
        'person_auth_user_id',
      ),
      email: sql<string>`${users.email}::text`.as('person_email'),
      status: sql<PhaseInvitee['status']>`'joined'`.as('person_status'),
      reachedAt: sql<string>`${profileUsers.createdAt}`.as('person_reached_at'),
      sortAt: sql<string>`${profileUsers.createdAt}`.as('person_sort_at'),
      hidden: sql<boolean>`false`.as('person_hidden'),
    })
    .from(profileUsers)
    .innerJoin(users, eq(users.authUserId, profileUsers.authUserId))
    .where(
      and(
        eq(profileUsers.profileId, decisionProfileId),
        inArray(users.profileId, selectHolders()),
        isPhaseInviteeAccount(),
        // A person can hold two membership rows on a profile; the older one is kept.
        notExists(
          db
            .select({ one: sql`1` })
            .from(olderMembers)
            .where(
              and(
                eq(olderMembers.profileId, decisionProfileId),
                eq(olderMembers.authUserId, profileUsers.authUserId),
                sql`(${olderMembers.createdAt}, ${olderMembers.id}) < (${profileUsers.createdAt}, ${profileUsers.id})`,
              ),
            ),
        ),
      ),
    );

  return {
    holders,
    people: unionAll(invitedMembers, pendingInvites, participants).as(
      'phase_people',
    ),
  };
};

/** One page of the people a phase lists. Makes NO access check. */
export const readPhasePeoplePage = async ({
  status,
  cursor,
  limit,
  ...scope
}: PhasePeopleScope & {
  status?: PhaseInvitee['status'];
  cursor?: string | null;
  limit: number;
}): Promise<Paginated<PhaseInvitee>> => {
  const after = cursor ? parseCursor(cursor) : undefined;
  const { holders, people } = await buildPhasePeople(scope);

  // db.select: the page is read from a union of three sources.
  const rows = await db
    .with(holders)
    .select({
      section: people.section,
      rowId: people.rowId,
      email: people.email,
      status: people.status,
      at: people.reachedAt,
      sortAt: sql<string>`${people.sortAt}::text`,
      name: users.name,
      profile: {
        id: profiles.id,
        name: profiles.name,
        slug: profiles.slug,
        bio: profiles.bio,
        email: profiles.email,
        type: profiles.type,
      },
      avatarImage: {
        id: objectsInStorage.id,
        name: objectsInStorage.name,
      },
    })
    .from(people)
    .leftJoin(users, eq(users.authUserId, people.authUserId))
    .leftJoin(profiles, eq(profiles.id, users.profileId))
    .leftJoin(objectsInStorage, eq(objectsInStorage.id, profiles.avatarImageId))
    .where(
      and(
        eq(people.hidden, false),
        status ? eq(people.status, status) : undefined,
        after
          ? sql`(${people.section}, ${people.sortAt}, ${people.rowId}) > (${after.section}::int, ${after.sortAt}::timestamptz, ${after.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(asc(people.section), asc(people.sortAt), asc(people.rowId))
    .limit(limit + 1);

  const page = rows.slice(0, limit);
  const last = page.at(-1);

  return {
    items: page.map((row) => ({
      email: row.email,
      name: row.name,
      profile: row.profile && { ...row.profile, avatarImage: row.avatarImage },
      status: row.status,
      source: row.section === PARTICIPANT_SECTION ? 'participant' : 'invited',
      at: toIsoString(row.at),
    })),
    next:
      rows.length > limit && last != null
        ? encodeCursor<PhasePeopleCursor>({
            section: last.section,
            sortAt: last.sortAt,
            id: last.rowId,
          })
        : null,
  };
};

/** How many people a phase lists, by status. Makes NO access check. */
export const readPhasePeopleCounts = async (
  scope: PhasePeopleScope,
): Promise<Omit<PhaseInviteeCounts, 'phaseId'>> => {
  const { holders, people } = await buildPhasePeople(scope);
  const countWhere = (condition: unknown) =>
    sql<number>`(count(*) FILTER (WHERE ${condition}))::int`;

  // db.select: count(*) over the union the list pages through.
  const [counts] = await db
    .with(holders)
    .select({
      total: countWhere(sql`NOT ${people.hidden}`),
      invited: countWhere(
        sql`NOT ${people.hidden} AND ${people.status} = 'invited'`,
      ),
      joined: countWhere(
        sql`NOT ${people.hidden} AND ${people.status} = 'joined'`,
      ),
      inviteeCount: countWhere(sql`${people.section} = ${INVITED_SECTION}`),
    })
    .from(people);

  return counts ?? { total: 0, invited: 0, joined: 0, inviteeCount: 0 };
};

const parseCursor = (cursor: string): PhasePeopleCursor => {
  const parsed = cursorSchema.safeParse(decodeCursor<unknown>(cursor));
  if (!parsed.success) {
    throw new CommonError('Invalid cursor');
  }
  return parsed.data;
};
