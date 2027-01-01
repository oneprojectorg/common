import {
  type DbClient,
  and,
  db as defaultDb,
  eq,
  inArray,
  isNull,
  ne,
} from '@op/db/client';
import { processPseudonyms, users } from '@op/db/schema';

export const pseudonymKey = (scopeProfileId: string, id: string) =>
  `${scopeProfileId}:${id}`;

export const isAnonymousPseudonym = () =>
  and(
    eq(processPseudonyms.isAnonymous, true),
    isNull(processPseudonyms.retiredAt),
  );

const unique = (ids: ReadonlyArray<string>) => [...new Set(ids)];

const inScope = (
  numbers: Map<string, number>,
  scopeProfileId: string,
  ids: ReadonlyArray<string>,
) => {
  const byId = new Map<string, number>();
  for (const id of ids) {
    const number = numbers.get(pseudonymKey(scopeProfileId, id));
    if (number !== undefined) {
      byId.set(id, number);
    }
  }
  return byId;
};

export async function getPseudonymsByAuthUser({
  scopeProfileIds,
  authUserIds,
  db = defaultDb,
}: {
  scopeProfileIds: ReadonlyArray<string>;
  authUserIds: ReadonlyArray<string>;
  db?: DbClient;
}): Promise<Map<string, number>> {
  const scopes = unique(scopeProfileIds);
  const ids = unique(authUserIds);
  if (scopes.length === 0 || ids.length === 0) {
    return new Map();
  }

  const rows = await db
    .select({
      scopeProfileId: processPseudonyms.profileId,
      authUserId: processPseudonyms.authUserId,
      number: processPseudonyms.number,
    })
    .from(processPseudonyms)
    .where(
      and(
        inArray(processPseudonyms.profileId, scopes),
        inArray(processPseudonyms.authUserId, ids),
        isAnonymousPseudonym(),
      ),
    );
  return new Map(
    rows.map((row) => [
      pseudonymKey(row.scopeProfileId, row.authUserId),
      row.number,
    ]),
  );
}

export async function getScopePseudonymsByAuthUser({
  scopeProfileId,
  authUserIds,
  db,
}: {
  scopeProfileId: string;
  authUserIds: ReadonlyArray<string>;
  db?: DbClient;
}): Promise<Map<string, number>> {
  return inScope(
    await getPseudonymsByAuthUser({
      scopeProfileIds: [scopeProfileId],
      authUserIds,
      db,
    }),
    scopeProfileId,
    authUserIds,
  );
}

export async function getPseudonymsByProfile({
  scopeProfileIds,
  profileIds,
  excludeAuthUserId,
  db = defaultDb,
}: {
  scopeProfileIds: ReadonlyArray<string>;
  profileIds: ReadonlyArray<string>;
  excludeAuthUserId?: string;
  db?: DbClient;
}): Promise<Map<string, number>> {
  const scopes = unique(scopeProfileIds);
  const ids = unique(profileIds);
  if (scopes.length === 0 || ids.length === 0) {
    return new Map();
  }

  const rows = await db
    .select({
      scopeProfileId: processPseudonyms.profileId,
      profileId: users.profileId,
      number: processPseudonyms.number,
    })
    .from(processPseudonyms)
    .innerJoin(users, eq(users.authUserId, processPseudonyms.authUserId))
    .where(
      and(
        inArray(processPseudonyms.profileId, scopes),
        inArray(users.profileId, ids),
        isAnonymousPseudonym(),
        excludeAuthUserId
          ? ne(processPseudonyms.authUserId, excludeAuthUserId)
          : undefined,
      ),
    );

  const numbers = new Map<string, number>();
  for (const row of rows) {
    if (row.profileId) {
      numbers.set(pseudonymKey(row.scopeProfileId, row.profileId), row.number);
    }
  }
  return numbers;
}

export async function getScopePseudonymsByProfile({
  scopeProfileId,
  profileIds,
  excludeAuthUserId,
  db,
}: {
  scopeProfileId: string;
  profileIds: ReadonlyArray<string>;
  excludeAuthUserId?: string;
  db?: DbClient;
}): Promise<Map<string, number>> {
  return inScope(
    await getPseudonymsByProfile({
      scopeProfileIds: [scopeProfileId],
      profileIds,
      excludeAuthUserId,
      db,
    }),
    scopeProfileId,
    profileIds,
  );
}
