import {
  type SQL,
  type SQLWrapper,
  and,
  db,
  eq,
  inArray,
  or,
  sql,
} from '@op/db/client';
import { processPseudonyms, users } from '@op/db/schema';

import {
  pseudonymousProfileId,
  toPseudonymousProfile,
} from './pseudonymousProfileId';

const UUID_SHAPE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getReviewerPseudonyms(
  scopeProfileId: string | null,
  profileIds: string[],
  viewerAuthUserId: string | undefined,
): Promise<Map<string, number>> {
  if (!scopeProfileId || profileIds.length === 0) {
    return new Map();
  }
  const rows = await db
    .select({
      profileId: users.profileId,
      authUserId: processPseudonyms.authUserId,
      number: processPseudonyms.number,
    })
    .from(processPseudonyms)
    .innerJoin(users, eq(users.authUserId, processPseudonyms.authUserId))
    .where(
      and(
        eq(processPseudonyms.profileId, scopeProfileId),
        inArray(users.profileId, [...new Set(profileIds)]),
        eq(processPseudonyms.isAnonymous, true),
      ),
    );
  const byProfileId = new Map<string, number>();
  for (const row of rows) {
    if (row.profileId && row.authUserId !== viewerAuthUserId) {
      byProfileId.set(row.profileId, row.number);
    }
  }
  return byProfileId;
}

export async function getReviewerRedactor(
  scopeProfileId: string | null,
  profileIds: string[],
  { viewerAuthUserId }: { viewerAuthUserId?: string } = {},
) {
  const pseudonyms = await getReviewerPseudonyms(
    scopeProfileId,
    profileIds,
    viewerAuthUserId,
  );
  const redact = <P extends { id: string }>(profile: P) => {
    const participantNumber = pseudonyms.get(profile.id);
    return participantNumber === undefined || !scopeProfileId
      ? profile
      : toPseudonymousProfile(profile, {
          scopeProfileId,
          participantNumber,
          keepId: false,
        });
  };
  const shownId = (profileId: string) => redact({ id: profileId }).id;
  const isAnonymous = (profileId: string) => pseudonyms.has(profileId);
  const participantNumberOf = (profileId: string) =>
    pseudonyms.get(profileId) ?? null;
  const redactReviewers = <A extends { reviewer: { id: string } }>(
    assignments: A[],
  ) =>
    assignments.map((assignment) => ({
      ...assignment,
      reviewer: redact(assignment.reviewer),
    }));
  return {
    redact,
    redactReviewers,
    shownId,
    isAnonymous,
    participantNumberOf,
  };
}

export async function resolveShownProfileIds(
  scopeProfileId: string | null,
  shownIds: string[],
  { viewerAuthUserId }: { viewerAuthUserId?: string } = {},
): Promise<Map<string, string>> {
  const validIds = shownIds.filter((id) => UUID_SHAPE.test(id));
  if (!scopeProfileId) {
    return new Map(validIds.map((id) => [id, id]));
  }
  if (validIds.length === 0) {
    return new Map();
  }

  const rows = await db
    .select({
      number: processPseudonyms.number,
      profileId: users.profileId,
      authUserId: processPseudonyms.authUserId,
    })
    .from(processPseudonyms)
    .innerJoin(users, eq(users.authUserId, processPseudonyms.authUserId))
    .where(
      and(
        eq(processPseudonyms.profileId, scopeProfileId),
        eq(processPseudonyms.isAnonymous, true),
        or(
          inArray(users.profileId, validIds),
          inArray(
            pseudonymousProfileIdSql(scopeProfileId, processPseudonyms.number),
            validIds,
          ),
        ),
      ),
    );

  const realByShownId = new Map<string, string>();
  const hiddenProfileIds = new Set<string>();
  for (const row of rows) {
    if (row.profileId) {
      realByShownId.set(
        pseudonymousProfileId(scopeProfileId, row.number),
        row.profileId,
      );
      if (row.authUserId !== viewerAuthUserId) {
        hiddenProfileIds.add(row.profileId);
      }
    }
  }

  const resolved = new Map<string, string>();
  for (const shownId of validIds) {
    const realId =
      realByShownId.get(shownId) ??
      (hiddenProfileIds.has(shownId) ? undefined : shownId);
    if (realId) {
      resolved.set(shownId, realId);
    }
  }
  return resolved;
}

export async function resolveShownProfileId(
  scopeProfileId: string | null,
  shownId: string,
  options: { viewerAuthUserId?: string } = {},
): Promise<string | null> {
  const resolved = await resolveShownProfileIds(
    scopeProfileId,
    [shownId],
    options,
  );
  return resolved.get(shownId) ?? null;
}

export const pseudonymousProfileIdSql = (
  scopeProfileId: string,
  participantNumber: SQLWrapper,
): SQL<string> => {
  const hex = sql`encode(sha256(convert_to('pseudonym:' || ${scopeProfileId}::text || ':' || (${participantNumber})::text, 'UTF8')), 'hex')`;
  return sql<string>`(substr(${hex}, 1, 8) || '-' || substr(${hex}, 9, 4) || '-8' || substr(${hex}, 14, 3) || '-' || to_hex(((position(substr(${hex}, 17, 1) in '0123456789abcdef') - 1) & 3) | 8) || substr(${hex}, 18, 3) || '-' || substr(${hex}, 21, 12))::uuid`;
};
