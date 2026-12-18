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
import type { SQL, SQLWrapper } from 'drizzle-orm';
import { alias, unionAll } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import {
  ValidationError,
  decodeCursor,
  encodeCursor,
  excludeGlobalUsers,
} from '../../utils';
import type { Paginated } from '../../utils/pagination';
import { prepareDecisionPermissionHolders } from './getProfileIdsWithDecisionPermission';
import {
  inviteeProfileColumns,
  isPhaseInviteeAccount,
  selectPendingInviteStatus,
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
  section: z.number().int().min(INVITED_SECTION).max(PARTICIPANT_SECTION),
  // As Postgres writes a timestamptz, which the page query casts it back to.
  sortAt: z
    .string()
    .regex(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:\d{2})?$/,
    ),
  id: z.uuid(),
});

type PhasePeopleCursor = z.infer<typeof cursorSchema>;

/**
 * The columns every source of the union has. Drizzle does not qualify a
 * reference to them, so each has a name no joined table holds.
 */
const personColumns = (person: {
  section: number;
  rowId: SQLWrapper;
  authUserId: SQLWrapper;
  email: SQLWrapper;
  status: SQLWrapper;
  reachedAt: SQLWrapper;
  sortAt: SQLWrapper;
  hidden: SQLWrapper;
}) => ({
  section: sql<number>`${person.section}::int`.as('person_section'),
  rowId: sql<string>`${person.rowId}`.as('person_row_id'),
  authUserId: sql<string | null>`${person.authUserId}`.as(
    'person_auth_user_id',
  ),
  email: sql<string>`${person.email}::text`.as('person_email'),
  status: sql<PhaseInvitee['status']>`${person.status}`.as('person_status'),
  reachedAt: sql<string>`${person.reachedAt}`.as('person_reached_at'),
  sortAt: sql<string>`${person.sortAt}`.as('person_sort_at'),
  hidden: sql<boolean>`${person.hidden}`.as('person_hidden'),
});

/**
 * Everyone a phase lists, one row per person: its invite list oldest first
 * (section 0), then the people who hold an action of the phase on the decision
 * itself, longest joined first (section 1). An invitee who is also a
 * participant has `hidden` set on the invite-list row, which the count of the
 * invite list still reads. Makes NO access check.
 */
const buildPhasePeople = async ({
  phaseProfileId,
  decisionProfileId,
  actionBits,
  sections = [INVITED_SECTION, PARTICIPANT_SECTION],
}: PhasePeopleScope & {
  /** The sections a reader needs: the rows of another are not computed. */
  sections?: number[];
}) => {
  // No phase is counted: the invite list of a phase is read on its own.
  const selectHolderProfileIds = await prepareDecisionPermissionHolders({
    decisionProfileId,
    permission: actionBits,
    phase: null,
  });
  const holders = db.$with('holder_profiles').as(selectHolderProfileIds());
  const selectHolders = () =>
    db.select({ profileId: holders.profileId }).from(holders);
  const isRead = (section: number) =>
    sections.includes(section) ? undefined : sql`false`;

  const { status, reachedAt } = selectPhaseMemberStatus(decisionProfileId);

  const invitedMembers = db
    .select(
      personColumns({
        section: INVITED_SECTION,
        rowId: profileUsers.id,
        authUserId: profileUsers.authUserId,
        email: users.email,
        status,
        reachedAt,
        sortAt: profileUsers.createdAt,
        hidden: sql`coalesce(${inArray(users.profileId, selectHolders())}, false)`,
      }),
    )
    .from(profileUsers)
    .innerJoin(users, eq(users.authUserId, profileUsers.authUserId))
    .where(
      and(
        eq(profileUsers.profileId, phaseProfileId),
        isPhaseInviteeAccount(),
        isRead(INVITED_SECTION),
      ),
    );

  const pendingInvites = db
    .select(
      personColumns({
        section: INVITED_SECTION,
        rowId: profileInvites.id,
        authUserId: sql`NULL::uuid`,
        email: profileInvites.email,
        status: selectPendingInviteStatus(decisionProfileId),
        reachedAt: profileInvites.createdAt,
        sortAt: profileInvites.createdAt,
        hidden: exists(
          db
            .select({ one: sql`1` })
            .from(participantUsers)
            .where(
              and(
                eq(sql`lower(${participantUsers.email})`, profileInvites.email),
                inArray(participantUsers.profileId, selectHolders()),
              ),
            ),
        ),
      }),
    )
    .from(profileInvites)
    .where(
      and(
        eq(profileInvites.profileId, phaseProfileId),
        isNull(profileInvites.acceptedOn),
        isRead(INVITED_SECTION),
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
    .select(
      personColumns({
        section: PARTICIPANT_SECTION,
        rowId: profileUsers.id,
        authUserId: profileUsers.authUserId,
        email: users.email,
        status: sql`'joined'`,
        reachedAt: profileUsers.createdAt,
        sortAt: profileUsers.createdAt,
        hidden: sql`false`,
      }),
    )
    .from(profileUsers)
    .innerJoin(users, eq(users.authUserId, profileUsers.authUserId))
    .where(
      and(
        eq(profileUsers.profileId, decisionProfileId),
        inArray(users.profileId, selectHolders()),
        isPhaseInviteeAccount(),
        isRead(PARTICIPANT_SECTION),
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
  const { holders, people } = await buildPhasePeople({
    ...scope,
    sections: [
      // The invite list is behind a cursor that has reached the participants.
      ...(after?.section === PARTICIPANT_SECTION ? [] : [INVITED_SECTION]),
      // A participant has joined.
      ...(status && status !== 'joined' ? [] : [PARTICIPANT_SECTION]),
    ],
  });

  // db.select: the page is read from a union of three sources.
  const rows = await db
    .with(holders)
    .select({
      section: people.section,
      rowId: people.rowId,
      authUserId: people.authUserId,
      email: people.email,
      status: people.status,
      at: people.reachedAt,
      sortAt: sql<string>`${people.sortAt}::text`,
      name: users.name,
      ...inviteeProfileColumns,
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
  const pseudonyms = await getParticipantPseudonyms(
    scope.decisionProfileId,
    page.flatMap((row) =>
      row.section === PARTICIPANT_SECTION && row.authUserId
        ? [row.authUserId]
        : [],
    ),
  );

  return {
    items: page.map((row) => {
      const participantNumber =
        row.section === PARTICIPANT_SECTION && row.authUserId
          ? (pseudonyms.get(row.authUserId) ?? null)
          : null;
      const source: PhaseInvitee['source'] =
        row.section === PARTICIPANT_SECTION ? 'participant' : 'invited';
      const base = { status: row.status, source, at: toIsoString(row.at) };
      // A participant who is anonymous in the process shows only their number,
      // so the list cannot be matched against the member list by elimination.
      return participantNumber === null
        ? {
            ...base,
            email: row.email,
            name: row.name,
            profile: row.profile && {
              ...row.profile,
              avatarImage: row.avatarImage,
            },
          }
        : { ...base, email: '', name: null, profile: null, participantNumber };
    }),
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
  const countWhere = (condition: SQL) =>
    sql<number>`(count(*) FILTER (WHERE ${condition}))::int`;
  const countStatus = (status: PhaseInvitee['status']) =>
    countWhere(sql`NOT ${people.hidden} AND ${people.status} = ${status}`);

  // db.select: count(*) over the union the list pages through.
  const [counts] = await db
    .with(holders)
    .select({
      total: countWhere(sql`NOT ${people.hidden}`),
      added: countStatus('added'),
      invited: countStatus('invited'),
      joined: countStatus('joined'),
      inviteeCount: countWhere(sql`${people.section} = ${INVITED_SECTION}`),
    })
    .from(people);

  return (
    counts ?? { total: 0, added: 0, invited: 0, joined: 0, inviteeCount: 0 }
  );
};

/**
 * The emails on the invite list of a phase with no invite to the decision
 * yet. Makes NO access check.
 */
export const readAddedPhaseInviteeEmails = async (
  scope: Omit<PhasePeopleScope, 'actionBits'>,
): Promise<string[]> => {
  // No action is asked for, so no holder is read: a participant has joined,
  // and `hidden` marks only people who are not `added`.
  const { holders, people } = await buildPhasePeople({
    ...scope,
    actionBits: 0,
    sections: [INVITED_SECTION],
  });

  // db.select: read from the union the list pages through.
  const rows = await db
    .with(holders)
    .select({ email: people.email })
    .from(people)
    .where(eq(people.status, 'added'));

  return rows.map(({ email }) => email.toLowerCase());
};

// A cursor that does not decode and one of another shape are both the caller's error.
const parseCursor = (cursor: string): PhasePeopleCursor => {
  try {
    return cursorSchema.parse(decodeCursor<unknown>(cursor));
  } catch {
    throw new ValidationError('Invalid cursor');
  }
};

const getParticipantPseudonyms = async (
  decisionProfileId: string,
  authUserIds: string[],
): Promise<Map<string, number>> => {
  if (authUserIds.length === 0) {
    return new Map();
  }
  const rows = await db.query.processPseudonyms.findMany({
    where: {
      profileId: decisionProfileId,
      authUserId: { in: [...new Set(authUserIds)] },
      isAnonymous: true,
    },
    columns: { authUserId: true, number: true },
  });
  return new Map(rows.map((row) => [row.authUserId, row.number]));
};
