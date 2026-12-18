import { type SQLWrapper, and, db, eq, inArray, sql } from '@op/db/client';
import {
  processInstances,
  processPseudonyms,
  profileUsers,
  proposals,
} from '@op/db/schema';

import type { ProfileUserWithRelations } from './getProfileUserWithRelations';

export type MemberWithPseudonym = ProfileUserWithRelations & {
  participantNumber: number | null;
};

export const isNotPseudonymousIn = (
  scopeProfileId: SQLWrapper | string,
  authUserId: SQLWrapper,
) =>
  sql`NOT EXISTS (
    SELECT 1 FROM ${processPseudonyms} pp
    WHERE pp.profile_id = ${scopeProfileId}
      AND pp.auth_user_id = ${authUserId}
      AND pp.is_anonymous
  )`;

const memberScope = (profileId: SQLWrapper) =>
  sql`COALESCE((
    SELECT ${processInstances.profileId} FROM ${proposals}
    INNER JOIN ${processInstances} ON ${processInstances.id} = ${proposals.processInstanceId}
    WHERE ${proposals.profileId} = ${profileId}
  ), ${profileId})`;

export const isNotPseudonymousMember = (
  t: Pick<typeof profileUsers, 'profileId' | 'authUserId'> = profileUsers,
) => isNotPseudonymousIn(memberScope(t.profileId), t.authUserId);

async function getMemberScopes(
  profileIds: string[],
): Promise<Map<string, string>> {
  const rows = await db
    .select({
      profileId: proposals.profileId,
      scopeProfileId: processInstances.profileId,
    })
    .from(proposals)
    .innerJoin(
      processInstances,
      eq(processInstances.id, proposals.processInstanceId),
    )
    .where(inArray(proposals.profileId, [...new Set(profileIds)]));
  const scopes = new Map<string, string>();
  for (const row of rows) {
    if (row.scopeProfileId) {
      scopes.set(row.profileId, row.scopeProfileId);
    }
  }
  return scopes;
}

export async function applyMemberPseudonyms(
  members: ProfileUserWithRelations[],
): Promise<MemberWithPseudonym[]> {
  if (members.length === 0) {
    return [];
  }
  const scopes = await getMemberScopes(
    members.map((member) => member.profileId),
  );
  const scopeOf = (profileId: string) => scopes.get(profileId) ?? profileId;
  const pairs = members.map((member) => ({
    profileId: scopeOf(member.profileId),
    authUserId: member.authUserId,
  }));

  const rows = await db
    .select({
      profileId: processPseudonyms.profileId,
      authUserId: processPseudonyms.authUserId,
      number: processPseudonyms.number,
    })
    .from(processPseudonyms)
    .where(
      and(
        inArray(
          processPseudonyms.profileId,
          pairs.map((pair) => pair.profileId),
        ),
        inArray(
          processPseudonyms.authUserId,
          pairs.map((pair) => pair.authUserId),
        ),
        eq(processPseudonyms.isAnonymous, true),
      ),
    );
  const numbers = new Map(
    rows.map((row) => [`${row.profileId}:${row.authUserId}`, row.number]),
  );

  return members.map((member) => {
    const participantNumber = numbers.get(
      `${scopeOf(member.profileId)}:${member.authUserId}`,
    );
    if (participantNumber === undefined) {
      return { ...member, participantNumber: null };
    }
    return {
      ...member,
      name: '',
      email: null,
      about: null,
      profile: null,
      participantNumber,
    };
  });
}
