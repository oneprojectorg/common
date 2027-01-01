import { type SQLWrapper, db, eq, inArray, sql } from '@op/db/client';
import {
  processInstances,
  processPhases,
  processPseudonyms,
  proposals,
} from '@op/db/schema';

import {
  getPseudonymsByAuthUser,
  isAnonymousPseudonym,
  pseudonymKey,
} from '../decision/pseudonymLookup';
import type { ProfileUserWithRelations } from './getProfileUserWithRelations';

export type MemberWithPseudonym = ProfileUserWithRelations & {
  participantNumber: number | null;
};

export const isNotPseudonymousIn = (
  scopeProfileId: SQLWrapper | string,
  authUserId: SQLWrapper,
) =>
  sql`NOT EXISTS (
    SELECT 1 FROM ${processPseudonyms}
    WHERE ${processPseudonyms.profileId} = ${scopeProfileId}
      AND ${processPseudonyms.authUserId} = ${authUserId}
      AND ${isAnonymousPseudonym()}
  )`;

export async function getMemberScopes(
  profileIds: string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(profileIds)];
  if (ids.length === 0) {
    return new Map();
  }
  const [proposalRows, phaseRows] = await Promise.all([
    db
      .select({
        profileId: proposals.profileId,
        scopeProfileId: processInstances.profileId,
      })
      .from(proposals)
      .innerJoin(
        processInstances,
        eq(processInstances.id, proposals.processInstanceId),
      )
      .where(inArray(proposals.profileId, ids)),
    db
      .select({
        profileId: processPhases.profileId,
        scopeProfileId: processInstances.profileId,
      })
      .from(processPhases)
      .innerJoin(
        processInstances,
        eq(processInstances.id, processPhases.processInstanceId),
      )
      .where(inArray(processPhases.profileId, ids)),
  ]);
  const scopes = new Map<string, string>();
  for (const row of [...proposalRows, ...phaseRows]) {
    if (row.profileId && row.scopeProfileId) {
      scopes.set(row.profileId, row.scopeProfileId);
    }
  }
  return scopes;
}

export async function getMemberScope(profileId: string): Promise<string> {
  return (await getMemberScopes([profileId])).get(profileId) ?? profileId;
}

export async function applyMemberPseudonyms(
  members: ProfileUserWithRelations[],
  { scopeProfileId }: { scopeProfileId?: string } = {},
): Promise<MemberWithPseudonym[]> {
  if (members.length === 0) {
    return [];
  }
  const scopes = scopeProfileId
    ? new Map<string, string>()
    : await getMemberScopes(members.map((member) => member.profileId));
  const scopeOf = (profileId: string) =>
    scopeProfileId ?? scopes.get(profileId) ?? profileId;
  const pairs = members.map((member) => ({
    profileId: scopeOf(member.profileId),
    authUserId: member.authUserId,
  }));

  const numbers = await getPseudonymsByAuthUser({
    scopeProfileIds: pairs.map((pair) => pair.profileId),
    authUserIds: pairs.map((pair) => pair.authUserId),
  });

  return members.map((member) => {
    const participantNumber = numbers.get(
      pseudonymKey(scopeOf(member.profileId), member.authUserId),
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
