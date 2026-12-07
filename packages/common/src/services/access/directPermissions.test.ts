import { TestProfileUserDataManager } from '@op/common/testing';
import { GLOBAL_USER_PUBLIC } from '@op/core';
import { db } from '@op/db/client';
import { EntityType, profileUsers } from '@op/db/schema';
import { checkPermission, permission } from 'access-zones';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { UnauthorizedError, ValidationError } from '../../utils/error';
import { assertProfileAccess } from '../assert';
import { getProfileIdsWithDecisionPermission } from '../decision/getProfileIdsWithDecisionPermission';
import { decisionPermission } from '../decision/permissions';
import { getProfileAccessRoles, getProfileAccessUser } from './index';
import { runWithRequestCache } from './requestCache';
import { updateProfileUserPermissions } from './updateProfileUserPermissions';

const DECISION_BITS = [
  permission.READ,
  permission.UPDATE,
  ...Object.values(decisionPermission),
];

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

    // A member who is not an admin cannot grant anything.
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

    // The admin grants the newcomer REVIEW. One request scope: the denied
    // lookup is memoized, so the grant shows only if the write invalidates it.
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

    // The Member role holds VOTE and not REVIEW. A direct grant adds to it,
    // and a bit held both ways lists the member once.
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
    // The role and the grant stay apart on the member: a grant is not a role.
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

    // A request that names an unknown zone, or bits that are not a bitfield,
    // changes nothing.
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

    // The new set replaces the stored one: a zone set to 0 loses its row.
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

    // An empty set revokes everything.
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

    // The public is granted through a role only, never directly.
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
          const passing: string[] = [];
          for (const person of people) {
            const roles = await getProfileAccessRoles({
              user: { id: person.authUserId },
              profileId: profile.id,
            });
            if (
              requestedBits.some((bit) =>
                checkPermission({ decisions: bit }, roles),
              )
            ) {
              passing.push(person.userProfileId);
            }
          }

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
      // A run takes under 20 ms.
      { numRuns: 100 },
    );
  });
});
