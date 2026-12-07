import {
  type NormalizedRole,
  checkPermission,
  collapseRoles,
} from 'access-zones';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  getNormalizedDirectPermissions,
  getNormalizedRoles,
  pickEffectivePermissionRows,
} from './utils';

type Row = {
  accessZoneId: string;
  permission: number;
  profileId?: string | null;
};

const byZone = (row: Row) => row.accessZoneId;

const globalRow = (accessZoneId: string, permission: number): Row => ({
  accessZoneId,
  permission,
  profileId: null,
});

const scopedRow = (
  accessZoneId: string,
  permission: number,
  profileId: string,
): Row => ({ accessZoneId, permission, profileId });

describe('pickEffectivePermissionRows', () => {
  it('keeps global rows as-is when no scoped rows exist', () => {
    const rows = [globalRow('zoneA', 7), globalRow('zoneB', 4)];

    expect(pickEffectivePermissionRows(rows, byZone, 'profile-1')).toEqual(
      rows,
    );
  });

  it('treats an absent profileId field the same as null (global)', () => {
    const rows: Row[] = [{ accessZoneId: 'zoneA', permission: 7 }];

    expect(pickEffectivePermissionRows(rows, byZone, 'profile-1')).toEqual(
      rows,
    );
  });

  it('lets a scoped row override the global row when the global comes first', () => {
    const rows = [globalRow('zoneA', 7), scopedRow('zoneA', 1, 'profile-1')];

    expect(pickEffectivePermissionRows(rows, byZone, 'profile-1')).toEqual([
      scopedRow('zoneA', 1, 'profile-1'),
    ]);
  });

  it('lets a scoped row override the global row when the scoped comes first', () => {
    const rows = [scopedRow('zoneA', 1, 'profile-1'), globalRow('zoneA', 7)];

    expect(pickEffectivePermissionRows(rows, byZone, 'profile-1')).toEqual([
      scopedRow('zoneA', 1, 'profile-1'),
    ]);
  });

  it('only overrides the matching key, leaving other zones on their global rows', () => {
    const rows = [
      globalRow('zoneA', 7),
      globalRow('zoneB', 4),
      scopedRow('zoneA', 1, 'profile-1'),
    ];

    expect(pickEffectivePermissionRows(rows, byZone, 'profile-1')).toEqual([
      scopedRow('zoneA', 1, 'profile-1'),
      globalRow('zoneB', 4),
    ]);
  });

  it('drops rows scoped to a different profile', () => {
    const rows = [globalRow('zoneA', 7), scopedRow('zoneA', 1, 'profile-2')];

    expect(pickEffectivePermissionRows(rows, byZone, 'profile-1')).toEqual([
      globalRow('zoneA', 7),
    ]);
  });

  it('keeps a scoped row that has no global counterpart', () => {
    const rows = [scopedRow('zoneA', 1, 'profile-1')];

    expect(pickEffectivePermissionRows(rows, byZone, 'profile-1')).toEqual([
      scopedRow('zoneA', 1, 'profile-1'),
    ]);
  });

  it('drops all scoped rows when no profileId is given (fail closed)', () => {
    const rows = [
      globalRow('zoneA', 7),
      scopedRow('zoneA', 1, 'profile-1'),
      scopedRow('zoneB', 4, 'profile-2'),
    ];

    expect(pickEffectivePermissionRows(rows, byZone)).toEqual([
      globalRow('zoneA', 7),
    ]);
    expect(pickEffectivePermissionRows(rows, byZone, null)).toEqual([
      globalRow('zoneA', 7),
    ]);
  });

  it('keeps a single row per key when duplicate global rows exist', () => {
    const rows = [globalRow('zoneA', 7), globalRow('zoneA', 4)];

    const result = pickEffectivePermissionRows(rows, byZone, 'profile-1');

    expect(result).toHaveLength(1);
    expect(result[0]?.accessZoneId).toBe('zoneA');
  });

  it('keeps a single row per key when duplicate scoped rows exist', () => {
    const rows = [
      scopedRow('zoneA', 1, 'profile-1'),
      scopedRow('zoneA', 2, 'profile-1'),
    ];

    const result = pickEffectivePermissionRows(rows, byZone, 'profile-1');

    expect(result).toHaveLength(1);
    expect(result[0]?.profileId).toBe('profile-1');
  });

  it('returns an empty array for no rows', () => {
    expect(pickEffectivePermissionRows([], byZone, 'profile-1')).toEqual([]);
  });
});

describe('getNormalizedRoles', () => {
  const zone = (id: string, name: string) => ({ id, name });

  const roleJunctions = [
    {
      accessRole: {
        id: 'role-1',
        name: 'Member',
        zonePermissions: [
          {
            accessRoleId: 'role-1',
            accessZoneId: 'zoneA',
            permission: 7,
            profileId: null,
            accessZone: zone('zoneA', 'decisions'),
          },
          {
            accessRoleId: 'role-1',
            accessZoneId: 'zoneA',
            permission: 1,
            profileId: 'profile-1',
            accessZone: zone('zoneA', 'decisions'),
          },
          {
            accessRoleId: 'role-1',
            accessZoneId: 'zoneB',
            permission: 4,
            profileId: 'profile-2',
            accessZone: zone('zoneB', 'admin'),
          },
        ],
      },
    },
  ];

  it('applies per-profile overrides and drops foreign-scoped rows', () => {
    expect(
      getNormalizedRoles(roleJunctions, { profileId: 'profile-1' }),
    ).toEqual([{ id: 'role-1', name: 'Member', access: { decisions: 1 } }]);
  });

  it('uses only global rows when no profileId is given', () => {
    expect(getNormalizedRoles(roleJunctions)).toEqual([
      { id: 'role-1', name: 'Member', access: { decisions: 7 } },
    ]);
  });

  it('normalizes a role without zonePermissions to empty access', () => {
    expect(
      getNormalizedRoles([{ accessRole: { id: 'role-2', name: 'Empty' } }]),
    ).toEqual([{ id: 'role-2', name: 'Empty', access: {} }]);
  });
});

describe('getNormalizedDirectPermissions', () => {
  const zoneName = fc.constantFrom('profile', 'decisions', 'admin');
  // Zero one time in five: a row or a zone that grants no bit is its own case,
  // and a plain integer is almost never 0.
  const bitfield = fc.oneof(
    { weight: 1, arbitrary: fc.constant(0) },
    { weight: 4, arbitrary: fc.integer({ min: 0, max: 2 ** 31 - 1 }) },
  );
  const directRows = fc.array(
    fc.record({
      permission: bitfield,
      accessZone: fc.record({ name: zoneName }),
    }),
  );
  const roles = fc.array(
    fc.record({
      id: fc.uuid(),
      name: fc.string(),
      access: fc.dictionary(zoneName, bitfield),
    }),
  );

  /** The bits a member holds per zone: the union over every role and row. */
  const unionOfBits = (
    memberRoles: NormalizedRole[],
    rows: Array<{ permission: number; accessZone: { name: string } }>,
  ): Record<string, number> => {
    const bits: Record<string, number> = {};
    for (const role of memberRoles) {
      for (const [zone, permission] of Object.entries(role.access)) {
        bits[zone] = (bits[zone] ?? 0) | permission;
      }
    }
    for (const row of rows) {
      bits[row.accessZone.name] =
        (bits[row.accessZone.name] ?? 0) | row.permission;
    }
    return bits;
  };

  const withoutEmptyZones = (bits: Record<string, number>) =>
    Object.fromEntries(
      Object.entries(bits).filter(([, permission]) => permission !== 0),
    );

  it('folds rows for several zones into one grant with no id or name', () => {
    expect(
      getNormalizedDirectPermissions([
        { permission: 64, accessZone: { name: 'decisions' } },
        { permission: 2, accessZone: { name: 'profile' } },
        { permission: 0, accessZone: { name: 'admin' } },
      ]),
    ).toEqual([{ access: { decisions: 64, profile: 2 } }]);
  });

  it('returns one entry holding the union of the bits per zone, and none when no row grants a bit', () => {
    fc.assert(
      fc.property(directRows, (rows) => {
        const granted = withoutEmptyZones(unionOfBits([], rows));
        const entries = getNormalizedDirectPermissions(rows);

        expect(entries).toHaveLength(Object.keys(granted).length > 0 ? 1 : 0);
        // A grant, not a role: it carries no id and no name.
        expect(entries.every((entry) => !('id' in entry))).toBe(true);
        expect(collapseRoles(entries)).toEqual(granted);
      }),
      // Rows that all grant nothing come up in about 1 run in 40.
      { numRuns: 300 },
    );
  });

  it('lets a member do exactly what the bits of their roles and direct rows cover', () => {
    fc.assert(
      fc.property(
        roles,
        directRows,
        fc.dictionary(zoneName, bitfield),
        (memberRoles, rows, needed) => {
          const held = unionOfBits(memberRoles, rows);
          const isCovered = Object.entries(needed).every(
            ([zone, bits]) => ((held[zone] ?? 0) & bits) === bits,
          );

          expect(
            checkPermission(needed, [
              ...memberRoles,
              ...getNormalizedDirectPermissions(rows),
            ]),
          ).toBe(isCovered);
        },
      ),
    );
  });

  it('never takes away what the roles of the member grant', () => {
    fc.assert(
      fc.property(
        roles,
        directRows,
        fc.dictionary(zoneName, bitfield),
        (memberRoles, rows, mask) => {
          // Any subset of the role bits passes before the direct rows are added.
          const roleBits = unionOfBits(memberRoles, []);
          const needed = Object.fromEntries(
            Object.entries(roleBits).map(([zone, bits]) => [
              zone,
              bits & (mask[zone] ?? bits),
            ]),
          );

          expect(checkPermission(needed, memberRoles)).toBe(true);
          expect(
            checkPermission(needed, [
              ...memberRoles,
              ...getNormalizedDirectPermissions(rows),
            ]),
          ).toBe(true);
        },
      ),
    );
  });
});
