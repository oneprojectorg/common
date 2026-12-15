import { GLOBAL_USER_PUBLIC } from '@op/core';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';

// The merge reads no database; the module only needs the import to resolve.
vi.mock('@op/db/client', () => ({ db: {} }));

import { mergeGrantRows } from './index';

type Zone = { id: string; name: string };

type ZonePermissionRow = {
  accessRoleId: string;
  accessZoneId: string;
  permission: number;
  profileId?: string | null;
  accessZone: Zone;
};

type Role = {
  id: string;
  name: string;
  zonePermissions?: ZonePermissionRow[];
};

type GrantRow = {
  id: string;
  authUserId: string;
  roles: Array<{ accessRole: Role }>;
  zonePermissions?: Array<{ permission: number; accessZone: { name: string } }>;
};

const PROFILE_ID = 'profile-1';
const OTHER_PROFILE_ID = 'profile-2';
const OWN_AUTH_USER_ID = 'auth-user-1';

const ZONES: Zone[] = [
  { id: 'zone-profile', name: 'profile' },
  { id: 'zone-decisions', name: 'decisions' },
  { id: 'zone-admin', name: 'admin' },
];

// Restates the row choice `origin/dev` made: the first row scoped to the
// profile wins its zone, else the first global row.
const getAccessOnDev = (
  zonePermissions: ZonePermissionRow[],
  profileId: string | undefined,
): Record<string, number> => {
  const access: Record<string, number> = {};
  for (const zone of ZONES) {
    const rows = zonePermissions.filter((row) => row.accessZoneId === zone.id);
    const scoped = profileId
      ? rows.find((row) => row.profileId === profileId)
      : undefined;
    const effective =
      scoped ?? rows.find((row) => (row.profileId ?? null) === null);
    if (effective) {
      access[zone.name] = effective.permission;
    }
  }
  return access;
};

// Restates `mergeGrantRows` as it was on `origin/dev`, before grants existed.
const mergeOnDev = (
  rows: GrantRow[],
  userId: string | undefined,
  profileId: string | undefined,
) => ({
  baseRow: rows.find((row) => row.authUserId === userId) ?? rows[0],
  normalizedRoles: rows.flatMap((row) =>
    row.roles.map(({ accessRole }) => ({
      id: accessRole.id,
      name: accessRole.name,
      access: getAccessOnDev(accessRole.zonePermissions ?? [], profileId),
    })),
  ),
});

// A plain integer is almost never 0, and a role that grants nothing is a case.
const bitfield = fc.oneof(
  { weight: 1, arbitrary: fc.constant(0) },
  { weight: 4, arbitrary: fc.integer({ min: 0, max: 2 ** 31 - 1 }) },
);

const rowScope = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom(null, undefined) },
  { weight: 3, arbitrary: fc.constant(PROFILE_ID) },
  { weight: 1, arbitrary: fc.constant(OTHER_PROFILE_ID) },
);

const role: fc.Arbitrary<Role> = fc
  .record({
    id: fc.uuid(),
    name: fc.string(),
    rows: fc.option(
      fc.array(
        fc.record({
          accessZone: fc.constantFrom(...ZONES),
          permission: bitfield,
          profileId: rowScope,
        }),
        { maxLength: 6 },
      ),
      { nil: undefined, freq: 8 },
    ),
  })
  .map(({ id, name, rows }) => ({
    id,
    name,
    zonePermissions: rows?.map((row) => ({
      ...row,
      accessRoleId: id,
      accessZoneId: row.accessZone.id,
    })),
  }));

// A member with roles only: no direct rows, or direct rows that grant nothing.
const noDirectPermissions = fc.oneof(
  fc.constant(undefined),
  fc.constant([]),
  fc.array(
    fc.record({
      permission: fc.constant(0),
      accessZone: fc.record({
        name: fc.constantFrom(...ZONES.map((zone) => zone.name)),
      }),
    }),
    { minLength: 1, maxLength: 3 },
  ),
);

// Both rows draw from one pool, so a role can sit on the own and public row.
const grantRow = (authUserId: string, pool: Role[]): fc.Arbitrary<GrantRow> =>
  fc.record({
    id: fc.uuid(),
    authUserId: fc.constant(authUserId),
    // A row without a role is a real case, but most rows must hold some.
    roles: fc
      .oneof(
        { weight: 1, arbitrary: fc.constant([]) },
        { weight: 7, arbitrary: fc.shuffledSubarray(pool, { minLength: 1 }) },
      )
      .map((roles) => roles.map((accessRole) => ({ accessRole }))),
    zonePermissions: noDirectPermissions,
  });

const ownUser = { id: OWN_AUTH_USER_ID };

const callerRows: fc.Arbitrary<{
  rows: GrantRow[];
  user: { id: string } | undefined;
}> = fc.array(role, { minLength: 2, maxLength: 4 }).chain((pool) => {
  const own = grantRow(OWN_AUTH_USER_ID, pool);
  const publicRow = grantRow(GLOBAL_USER_PUBLIC, pool);
  return fc.oneof(
    fc.record({ rows: fc.tuple(own), user: fc.constant(ownUser) }),
    fc.record({
      rows: fc.tuple(publicRow),
      user: fc.constantFrom(undefined, ownUser, { id: GLOBAL_USER_PUBLIC }),
    }),
    fc.record({ rows: fc.tuple(own, publicRow), user: fc.constant(ownUser) }),
    fc.record({ rows: fc.tuple(publicRow, own), user: fc.constant(ownUser) }),
  );
});

// An organization lookup passes no profile, so only global rows count.
const checkedProfileId = fc.oneof(
  { weight: 4, arbitrary: fc.constant(PROFILE_ID) },
  { weight: 1, arbitrary: fc.constant(undefined) },
);

describe('mergeGrantRows', () => {
  it('returns for a caller with roles only what it returned before grants existed', () => {
    fc.assert(
      fc.property(callerRows, checkedProfileId, ({ rows, user }, profileId) => {
        const before = mergeOnDev(rows, user?.id, profileId);
        const merged = mergeGrantRows(rows, user, profileId);

        expect(merged.normalizedRoles).toStrictEqual(before.normalizedRoles);
        expect(merged.directGrants).toEqual([]);
        expect(merged.baseRow).toBe(before.baseRow);
      }),
      // Of 5000 samples, 69% merge two roles or more, 39% hold a scoped row
      // that overrides a global row, and 30% hold one role on both rows.
      { numRuns: 500 },
    );
  });
});
