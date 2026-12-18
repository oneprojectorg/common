import { type SQLWrapper, and, db, eq, inArray, sql } from '@op/db/client';
import { processPseudonyms, profileUsers } from '@op/db/schema';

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

export const isNotPseudonymousMember = (
  t: Pick<typeof profileUsers, 'profileId' | 'authUserId'> = profileUsers,
) => isNotPseudonymousIn(t.profileId, t.authUserId);

export async function applyMemberPseudonyms(
  members: ProfileUserWithRelations[],
): Promise<MemberWithPseudonym[]> {
  const pairs = members.map((member) => ({
    profileId: member.profileId,
    authUserId: member.authUserId,
  }));
  if (pairs.length === 0) {
    return [];
  }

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
      `${member.profileId}:${member.authUserId}`,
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
