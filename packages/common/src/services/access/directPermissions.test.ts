import * as cacheModule from '@op/cache';
import {
  TestProfileUserDataManager,
  makeDecisionPublic,
} from '@op/common/testing';
import { GLOBAL_USER_PUBLIC } from '@op/core';
import { db, inArray } from '@op/db/client';
import {
  EntityType,
  profileUserToAccessRoles,
  profileUsers,
} from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import { checkPermission, permission } from 'access-zones';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';

import { UnauthorizedError, ValidationError } from '../../utils/error';
import { assertProfileAccess } from '../assert';
import { createDecisionRole } from '../decision/decisionRoles';
import { getProfileIdsWithDecisionPermission } from '../decision/getProfileIdsWithDecisionPermission';
import {
  decisionPermission,
  fromDecisionBitField,
} from '../decision/permissions';
import { type AccessUser, profileUserCacheKey } from './cacheKeys';
import { getProfileAccessRoles, getProfileAccessUser } from './index';
import { createRole, updateRolePermissions } from './permissions';
import { runWithRequestCache } from './requestCache';
import { updateProfileUserPermissions } from './updateProfileUserPermissions';

const DECISION_BITS = [
  permission.READ,
  permission.UPDATE,
  ...Object.values(decisionPermission),
];

const EVERY_BIT = [
  permission.CREATE,
  permission.READ,
  permission.UPDATE,
  permission.DELETE,
  permission.ADMIN,
  ...Object.values(decisionPermission),
];

const NO_ACCESS = {
  admin: false,
  create: false,
  read: false,
  update: false,
  delete: false,
};

const getStoredDirectPermissions = async (
  profileUserId: string,
): Promise<Record<string, number>> => {
  const rows = await db.query.profileUserPermissionsOnAccessZones.findMany({
    where: { profileUserId },
    with: { accessZone: { columns: { name: true } } },
  });
  return Object.fromEntries(
    rows.map((row) => [row.accessZone.name, row.permission]),
  );
};

describe.concurrent('direct permissions', () => {
  it('lets an admin grant, extend and revoke what a member may do on a decision, with no role in between', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser, memberUsers } = await testData.createProfile({
      users: { admin: 1, member: 1 },
      type: EntityType.DECISION,
    });
    const [member] = memberUsers;
    if (!member) {
      throw new Error('Expected one member');
    }
    const newcomer = await testData.createMemberWithoutRole({
      profileId: profile.id,
    });
    const admin = { id: adminUser.authUserId };

    const assertHolds = (
      person: { authUserId: string },
      permissions: Record<string, number>,
    ) =>
      assertProfileAccess({
        user: { id: person.authUserId },
        profileId: profile.id,
        permissions,
      });
    const listReviewers = () =>
      getProfileIdsWithDecisionPermission({
        decisionProfileId: profile.id,
        permission: decisionPermission.REVIEW,
      });
    const review = { decisions: decisionPermission.REVIEW };

    await expect(
      updateProfileUserPermissions({
        user: { id: member.authUserId },
        profileUserId: newcomer.profileUserId,
        permissions: review,
      }),
    ).rejects.toThrow(UnauthorizedError);
    expect(await getStoredDirectPermissions(newcomer.profileUserId)).toEqual(
      {},
    );

    // One request scope: the denied lookup is memoized, so the grant shows
    // only if the write invalidates it.
    await runWithRequestCache(async () => {
      await expect(assertHolds(newcomer, review)).rejects.toThrow(
        UnauthorizedError,
      );
      await updateProfileUserPermissions({
        user: admin,
        profileUserId: newcomer.profileUserId,
        permissions: review,
      });
      await expect(assertHolds(newcomer, review)).resolves.toHaveLength(1);
    });
    await expect(
      assertHolds(newcomer, { decisions: decisionPermission.VOTE }),
    ).rejects.toThrow(UnauthorizedError);
    await expect(
      assertHolds(newcomer, { profile: permission.READ }),
    ).rejects.toThrow(UnauthorizedError);
    // No seeded role holds REVIEW, so only the direct grant can answer.
    expect(await listReviewers()).toEqual([newcomer.userProfileId]);

    const voteAndReview = {
      decisions: decisionPermission.VOTE | decisionPermission.REVIEW,
    };
    await expect(assertHolds(member, voteAndReview)).rejects.toThrow(
      UnauthorizedError,
    );
    await updateProfileUserPermissions({
      user: admin,
      profileUserId: member.profileUserId,
      permissions: voteAndReview,
    });
    await expect(assertHolds(member, voteAndReview)).resolves.toHaveLength(2);
    expect(
      await getProfileAccessUser({
        user: { id: member.authUserId },
        profileId: profile.id,
      }),
    ).toMatchObject({
      roles: [{ name: 'Member' }],
      grants: [{ access: voteAndReview }],
    });
    const voters = await getProfileIdsWithDecisionPermission({
      decisionProfileId: profile.id,
      permission: decisionPermission.VOTE,
    });
    expect(voters).toEqual([member.userProfileId]);

    const refused: Record<string, number>[] = [
      { 'no-such-zone': permission.READ },
      { decisions: -1 },
      { decisions: 1.5 },
    ];
    for (const permissions of refused) {
      await expect(
        updateProfileUserPermissions({
          user: admin,
          profileUserId: newcomer.profileUserId,
          permissions,
        }),
      ).rejects.toThrow(ValidationError);
    }
    expect(await getStoredDirectPermissions(newcomer.profileUserId)).toEqual(
      review,
    );

    expect(
      await updateProfileUserPermissions({
        user: admin,
        profileUserId: newcomer.profileUserId,
        permissions: { decisions: 0, profile: permission.READ },
      }),
    ).toEqual({ profile: permission.READ });
    expect(await getStoredDirectPermissions(newcomer.profileUserId)).toEqual({
      profile: permission.READ,
    });
    await assertHolds(newcomer, { profile: permission.READ });
    await expect(assertHolds(newcomer, review)).rejects.toThrow(
      UnauthorizedError,
    );
    expect(await listReviewers()).toEqual([member.userProfileId]);

    await updateProfileUserPermissions({
      user: admin,
      profileUserId: newcomer.profileUserId,
      permissions: {},
    });
    expect(await getStoredDirectPermissions(newcomer.profileUserId)).toEqual(
      {},
    );
    await expect(
      assertHolds(newcomer, { profile: permission.READ }),
    ).rejects.toThrow(UnauthorizedError);

    const [sentinel] = await db
      .insert(profileUsers)
      .values({ authUserId: GLOBAL_USER_PUBLIC, profileId: profile.id })
      .returning({ id: profileUsers.id });
    if (!sentinel) {
      throw new Error('Expected the sentinel row');
    }
    await expect(
      updateProfileUserPermissions({
        user: admin,
        profileUserId: sentinel.id,
        permissions: { decisions: decisionPermission.VOTE },
      }),
    ).rejects.toThrow(ValidationError);
    expect(await getStoredDirectPermissions(sentinel.id)).toEqual({});
  });

  it('lists as holders of a permission exactly the members the assert lets through', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser, memberUsers } = await testData.createProfile({
      users: { admin: 1, member: 1 },
      type: EntityType.DECISION,
    });
    const people = [
      ...memberUsers,
      await testData.createMemberWithoutRole({ profileId: profile.id }),
      await testData.createMemberWithoutRole({ profileId: profile.id }),
    ];
    const admin = { id: adminUser.authUserId };

    const bits = fc
      .subarray(DECISION_BITS)
      .map((chosen) => chosen.reduce((all, bit) => all | bit, 0));
    const grant = fc.record({ decisions: bits, profile: bits });

    await fc.assert(
      fc.asyncProperty(
        fc.tuple(...people.map(() => grant)),
        fc.subarray(DECISION_BITS, { minLength: 1 }),
        async (grants, requestedBits) => {
          await Promise.all(
            people.map((person, index) =>
              updateProfileUserPermissions({
                user: admin,
                profileUserId: person.profileUserId,
                permissions: grants[index] ?? {},
              }),
            ),
          );

          // The list takes a holder of any requested bit, so the assert is
          // asked one bit at a time.
          const passing = (
            await Promise.all(
              people.map(async (person) => {
                const roles = await getProfileAccessRoles({
                  user: { id: person.authUserId },
                  profileId: profile.id,
                });
                return requestedBits.some((bit) =>
                  checkPermission({ decisions: bit }, roles),
                )
                  ? [person.userProfileId]
                  : [];
              }),
            )
          ).flat();

          const tracked = new Set(people.map((person) => person.userProfileId));
          const holders = await getProfileIdsWithDecisionPermission({
            decisionProfileId: profile.id,
            permission: requestedBits.reduce((all, bit) => all | bit, 0),
          });

          expect(holders.filter((id) => tracked.has(id)).sort()).toEqual(
            passing.sort(),
          );
        },
      ),
      // Every run writes and reads the database. The budget stays under the
      // 30s test timeout, so a slow database runs fewer cases instead of
      // timing out without a seed.
      { numRuns: 100, interruptAfterTimeLimit: 15_000 },
    );
  });

  it(
    'reads an entry cached before grants existed as the roles it holds',
    // The test swaps the shared cache read.
    { concurrent: false },
    async ({ task, onTestFinished }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, memberUsers } = await testData.createProfile({
        users: { admin: 1, member: 1 },
        type: EntityType.DECISION,
      });
      const [member] = memberUsers;
      if (!member) {
        throw new Error('Expected one member');
      }
      await makeDecisionPublic({ profileId: profile.id });

      const probes = [
        { decisions: decisionPermission.VOTE },
        { decisions: permission.UPDATE },
        { decisions: decisionPermission.REVIEW },
        { profile: permission.READ },
        { profile: permission.ADMIN },
      ];
      const callers: Array<{
        user: AccessUser | undefined;
        roleNames: string[];
        allowed: boolean[];
      }> = [
        {
          user: { id: member.authUserId },
          roleNames: ['Member', 'Public'],
          allowed: [true, true, false, true, false],
        },
        {
          user: undefined,
          roleNames: ['Public'],
          allowed: [true, false, false, false, false],
        },
      ];

      const getAllowed = async (user: AccessUser | undefined) => {
        const allowed: boolean[] = [];
        for (const permissions of probes) {
          allowed.push(
            await assertProfileAccess({
              user,
              profileId: profile.id,
              permissions,
            }).then(
              () => true,
              (error: unknown) => {
                if (error instanceof UnauthorizedError) {
                  return false;
                }
                throw error;
              },
            ),
          );
        }
        return allowed;
      };

      const readCache = cacheModule.cache;
      // Redis returns parsed JSON, so each entry is kept as JSON.
      const legacyEntries = new Map<string, string>();
      const recordSpy = vi
        .spyOn(cacheModule, 'cache')
        .mockImplementation(async (args) => {
          const entry = await readCache(args);
          if (args.type === 'profileUser' && isAccessRecord(entry)) {
            const { grants: _, ...entryWithoutGrants } = entry;
            legacyEntries.set(
              (args.params ?? []).join(':'),
              JSON.stringify(entryWithoutGrants),
            );
          }
          return entry;
        });
      const freshRoles = new Map<AccessUser | undefined, unknown>();
      for (const { user, roleNames, allowed } of callers) {
        const entry = await getProfileAccessUser({
          user,
          profileId: profile.id,
        });
        if (!entry) {
          throw new Error('Expected an access record');
        }
        expect(entry.roles.map((role) => role.name).sort()).toEqual(roleNames);
        expect(entry.grants).toEqual([]);
        expect(await getAllowed(user)).toEqual(allowed);
        freshRoles.set(user, entry.roles);
      }
      recordSpy.mockRestore();

      // The harness has no Redis and this read skips the in-process layer, so
      // the real cache never answers. This stands in for a Redis hit.
      let legacyReads = 0;
      const cacheSpy = vi
        .spyOn(cacheModule, 'cache')
        .mockImplementation(async (args) => {
          const legacyEntry =
            args.type === 'profileUser'
              ? legacyEntries.get((args.params ?? []).join(':'))
              : undefined;
          if (legacyEntry === undefined) {
            return readCache(args);
          }
          legacyReads += 1;
          const parsed: unknown = JSON.parse(legacyEntry);
          return parsed;
        });
      onTestFinished(() => cacheSpy.mockRestore());

      for (const { user, allowed } of callers) {
        expect(
          await getProfileAccessRoles({ user, profileId: profile.id }),
        ).toEqual(freshRoles.get(user));
        expect(await getAllowed(user)).toEqual(allowed);
      }
      // Each lookup reads the caller's own entry, if any, and the public one.
      // Each caller: one roles read and one read per probe.
      const entriesPerLookup = (user: AccessUser | undefined) =>
        [
          ...(user
            ? [profileUserCacheKey({ user, profileId: profile.id })]
            : []),
          profileUserCacheKey({ profileId: profile.id }),
        ].filter((key) => legacyEntries.has(key.join(':'))).length;
      expect(legacyReads).toBe(
        callers.reduce(
          (sum, { user }) => sum + entriesPerLookup(user) * (1 + probes.length),
          0,
        ),
      );
    },
  );

  it('lists as holders of a permission exactly the members whose roles hold it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const {
      profile,
      adminUser,
      allUsers: people,
    } = await testData.createProfile({
      users: { admin: 1, member: 3 },
      type: EntityType.DECISION,
    });
    const admin = { id: adminUser.authUserId };

    const reviewer = await createDecisionRole({
      name: 'Reviewer',
      profileId: profile.id,
      permissions: {
        decisions: {
          type: 'decision',
          value: fromDecisionBitField(decisionPermission.REVIEW),
        },
      },
    });
    const observer = await createRole({
      name: 'Observer',
      zoneName: 'profile',
      permissions: { ...NO_ACCESS, read: true },
      profileId: profile.id,
      user: admin,
    });
    await updateRolePermissions({
      roleId: observer.id,
      zoneName: 'decisions',
      permissions: NO_ACCESS,
      user: admin,
    });
    // A row scoped to this profile: Member keeps its global bits elsewhere.
    await updateRolePermissions({
      roleId: ROLES.MEMBER.id,
      zoneName: 'decisions',
      permissions: { ...NO_ACCESS, update: true },
      user: admin,
      profileId: profile.id,
    });

    // No role holds INVITE_MEMBERS, SUBMIT_PROPOSALS, VOTE or
    // DEVELOP_PROPOSALS here: the scoped row takes them from Member.
    const decisionBitsByRole = new Map<string, number>([
      [
        ROLES.ADMIN.id,
        permission.ADMIN |
          permission.CREATE |
          permission.READ |
          permission.UPDATE |
          permission.DELETE,
      ],
      [ROLES.MEMBER.id, permission.UPDATE],
      // A decision role always holds READ.
      [reviewer.id, permission.READ | decisionPermission.REVIEW],
      [observer.id, 0],
    ]);
    const roleIds = [...decisionBitsByRole.keys()];

    await fc.assert(
      fc.asyncProperty(
        fc.tuple(...people.map(() => fc.subarray(roleIds))),
        fc.subarray(EVERY_BIT, { minLength: 2 }),
        async (heldRoleIds, severalBits) => {
          const assignments = people.flatMap((person, index) =>
            (heldRoleIds[index] ?? []).map((accessRoleId) => ({
              profileUserId: person.profileUserId,
              accessRoleId,
            })),
          );
          await db.transaction(async (tx) => {
            await tx.delete(profileUserToAccessRoles).where(
              inArray(
                profileUserToAccessRoles.profileUserId,
                people.map((person) => person.profileUserId),
              ),
            );
            if (assignments.length > 0) {
              await tx.insert(profileUserToAccessRoles).values(assignments);
            }
          });

          const requests = [
            ...EVERY_BIT,
            severalBits.reduce((all, bit) => all | bit, 0),
          ];
          for (const requested of requests) {
            const expected = people
              .filter((_, index) => {
                const held = (heldRoleIds[index] ?? []).reduce(
                  (bits, roleId) =>
                    bits | (decisionBitsByRole.get(roleId) ?? 0),
                  0,
                );
                return (held & requested) !== 0;
              })
              .map((person) => person.userProfileId);

            const holders = await getProfileIdsWithDecisionPermission({
              decisionProfileId: profile.id,
              permission: requested,
            });

            expect(holders.sort()).toEqual(expected.sort());
          }
        },
      ),
      // Each run writes the assignments and reads eleven lists.
      { numRuns: 20 },
    );
  });
});

const isAccessRecord = (
  entry: unknown,
): entry is { grants?: unknown } & Record<string, unknown> =>
  typeof entry === 'object' && entry !== null && 'roles' in entry;
