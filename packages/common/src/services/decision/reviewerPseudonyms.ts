import { type SQL, type SQLWrapper, and, db, eq, sql } from '@op/db/client';
import { processPseudonyms, users } from '@op/db/schema';

import { getPseudonymNumbers, pseudonymKey } from '../posts/postPseudonyms';
import {
  pseudonymousProfileId,
  toPseudonymousProfile,
} from './pseudonymousProfileId';

async function getReviewerPseudonyms(
  scopeProfileId: string | null,
  profileIds: string[],
): Promise<Map<string, number>> {
  if (!scopeProfileId) {
    return new Map();
  }
  const numbers = await getPseudonymNumbers([scopeProfileId], profileIds);
  const byProfileId = new Map<string, number>();
  for (const profileId of profileIds) {
    const participantNumber = numbers.get(
      pseudonymKey(scopeProfileId, profileId),
    );
    if (participantNumber !== undefined) {
      byProfileId.set(profileId, participantNumber);
    }
  }
  return byProfileId;
}

export async function getReviewerRedactor(
  scopeProfileId: string | null,
  profileIds: string[],
) {
  const pseudonyms = await getReviewerPseudonyms(scopeProfileId, profileIds);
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
  return { redact, shownId, isAnonymous, participantNumberOf };
}

export async function resolveShownProfileIds(
  scopeProfileId: string | null,
  shownIds: string[],
): Promise<Map<string, string>> {
  if (!scopeProfileId) {
    return new Map(shownIds.map((id) => [id, id]));
  }

  const rows = await db
    .select({
      number: processPseudonyms.number,
      profileId: users.profileId,
    })
    .from(processPseudonyms)
    .innerJoin(users, eq(users.authUserId, processPseudonyms.authUserId))
    .where(
      and(
        eq(processPseudonyms.profileId, scopeProfileId),
        eq(processPseudonyms.isAnonymous, true),
      ),
    );

  const realByShownId = new Map<string, string>();
  const anonymousProfileIds = new Set<string>();
  for (const row of rows) {
    if (row.profileId) {
      realByShownId.set(
        pseudonymousProfileId(scopeProfileId, row.number),
        row.profileId,
      );
      anonymousProfileIds.add(row.profileId);
    }
  }

  const resolved = new Map<string, string>();
  for (const shownId of shownIds) {
    const realId =
      realByShownId.get(shownId) ??
      (anonymousProfileIds.has(shownId) ? undefined : shownId);
    if (realId) {
      resolved.set(shownId, realId);
    }
  }
  return resolved;
}

export async function resolveShownProfileId(
  scopeProfileId: string | null,
  shownId: string,
): Promise<string | null> {
  const resolved = await resolveShownProfileIds(scopeProfileId, [shownId]);
  return resolved.get(shownId) ?? null;
}

export const pseudonymousProfileIdSql = (
  scopeProfileId: string,
  participantNumber: SQLWrapper,
): SQL<string> => {
  const hex = sql`encode(sha256(convert_to('pseudonym:' || ${scopeProfileId}::text || ':' || (${participantNumber})::text, 'UTF8')), 'hex')`;
  return sql<string>`(substr(${hex}, 1, 8) || '-' || substr(${hex}, 9, 4) || '-8' || substr(${hex}, 14, 3) || '-' || to_hex(((position(substr(${hex}, 17, 1) in '0123456789abcdef') - 1) & 3) | 8) || substr(${hex}, 18, 3) || '-' || substr(${hex}, 21, 12))::uuid`;
};
