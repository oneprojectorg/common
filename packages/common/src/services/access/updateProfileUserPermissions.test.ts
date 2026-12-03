import { TestProfileUserDataManager } from '@op/common/testing';
import { GLOBAL_USER_PUBLIC } from '@op/core';
import { db } from '@op/db/client';
import { profileUsers } from '@op/db/schema';
import { permission } from 'access-zones';
import { describe, expect, it } from 'vitest';

import { UnauthorizedError, ValidationError } from '../../utils/error';
import { assertProfileAccess } from '../assert';
import { decisionPermission } from '../decision/permissions';
import { runWithRequestCache } from './requestCache';
import { updateProfileUserPermissions } from './updateProfileUserPermissions';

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

describe.concurrent('updateProfileUserPermissions', () => {
  it('lets a member with no role pass the assert for the bits granted directly, and only for those', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile();
    const member = await testData.createMemberWithoutRole({
      profileId: profile.id,
    });
    const memberUser = { id: member.authUserId };

    // One request scope: the denied lookup is memoized, so the grant shows
    // only if the write invalidates it.
    await runWithRequestCache(async () => {
      await expect(
        assertProfileAccess({
          user: memberUser,
          profileId: profile.id,
          permissions: { decisions: decisionPermission.REVIEW },
        }),
      ).rejects.toThrow(UnauthorizedError);

      await updateProfileUserPermissions({
        user: { id: adminUser.authUserId },
        profileUserId: member.profileUserId,
        permissions: { decisions: decisionPermission.REVIEW },
      });

      await expect(
        assertProfileAccess({
          user: memberUser,
          profileId: profile.id,
          permissions: { decisions: decisionPermission.REVIEW },
        }),
      ).resolves.toHaveLength(1);
    });

    await expect(
      assertProfileAccess({
        user: memberUser,
        profileId: profile.id,
        permissions: { decisions: decisionPermission.VOTE },
      }),
    ).rejects.toThrow(UnauthorizedError);
    await expect(
      assertProfileAccess({
        user: memberUser,
        profileId: profile.id,
        permissions: { profile: permission.READ },
      }),
    ).rejects.toThrow(UnauthorizedError);
  });

  it('unions the bits granted directly with the bits of the roles of the member', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser, memberUsers } = await testData.createProfile({
      users: { admin: 1, member: 1 },
    });
    const [member] = memberUsers;
    if (!member) {
      throw new Error('Expected one member');
    }
    const memberUser = { id: member.authUserId };
    // The Member role holds VOTE and not REVIEW.
    const voteAndReview = {
      decisions: decisionPermission.VOTE | decisionPermission.REVIEW,
    };

    await expect(
      assertProfileAccess({
        user: memberUser,
        profileId: profile.id,
        permissions: voteAndReview,
      }),
    ).rejects.toThrow(UnauthorizedError);

    await updateProfileUserPermissions({
      user: { id: adminUser.authUserId },
      profileUserId: member.profileUserId,
      permissions: { decisions: decisionPermission.REVIEW },
    });

    await expect(
      assertProfileAccess({
        user: memberUser,
        profileId: profile.id,
        permissions: voteAndReview,
      }),
    ).resolves.toHaveLength(2);
  });

  it('denies a caller who is not an admin of the profile and writes nothing', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, memberUsers } = await testData.createProfile({
      users: { admin: 1, member: 1 },
    });
    const [member] = memberUsers;
    if (!member) {
      throw new Error('Expected one member');
    }
    const target = await testData.createMemberWithoutRole({
      profileId: profile.id,
    });

    await expect(
      updateProfileUserPermissions({
        user: { id: member.authUserId },
        profileUserId: target.profileUserId,
        permissions: { decisions: decisionPermission.REVIEW },
      }),
    ).rejects.toThrow(UnauthorizedError);

    expect(await getStoredDirectPermissions(target.profileUserId)).toEqual({});
  });

  it('replaces the stored set, removes a zone set to 0 or left out, and revokes the access at once', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile();
    const member = await testData.createMemberWithoutRole({
      profileId: profile.id,
    });
    const admin = { id: adminUser.authUserId };
    const memberUser = { id: member.authUserId };

    const granted = await updateProfileUserPermissions({
      user: admin,
      profileUserId: member.profileUserId,
      permissions: {
        decisions: decisionPermission.REVIEW,
        profile: permission.READ,
      },
    });
    expect(granted).toEqual({
      decisions: decisionPermission.REVIEW,
      profile: permission.READ,
    });
    await assertProfileAccess({
      user: memberUser,
      profileId: profile.id,
      permissions: { profile: permission.READ },
    });

    const replaced = await updateProfileUserPermissions({
      user: admin,
      profileUserId: member.profileUserId,
      permissions: { decisions: decisionPermission.VOTE, profile: 0 },
    });
    expect(replaced).toEqual({ decisions: decisionPermission.VOTE });
    expect(await getStoredDirectPermissions(member.profileUserId)).toEqual({
      decisions: decisionPermission.VOTE,
    });
    await expect(
      assertProfileAccess({
        user: memberUser,
        profileId: profile.id,
        permissions: { profile: permission.READ },
      }),
    ).rejects.toThrow(UnauthorizedError);
    await expect(
      assertProfileAccess({
        user: memberUser,
        profileId: profile.id,
        permissions: { decisions: decisionPermission.REVIEW },
      }),
    ).rejects.toThrow(UnauthorizedError);

    const cleared = await updateProfileUserPermissions({
      user: admin,
      profileUserId: member.profileUserId,
      permissions: {},
    });
    expect(cleared).toEqual({});
    expect(await getStoredDirectPermissions(member.profileUserId)).toEqual({});
  });

  it('rejects an unknown zone name and a bitfield that is not a non-negative integer, keeping the stored set', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile();
    const member = await testData.createMemberWithoutRole({
      profileId: profile.id,
    });
    const admin = { id: adminUser.authUserId };
    await updateProfileUserPermissions({
      user: admin,
      profileUserId: member.profileUserId,
      permissions: { decisions: decisionPermission.REVIEW },
    });

    await expect(
      updateProfileUserPermissions({
        user: admin,
        profileUserId: member.profileUserId,
        permissions: { 'no-such-zone': permission.READ },
      }),
    ).rejects.toThrow(ValidationError);
    await expect(
      updateProfileUserPermissions({
        user: admin,
        profileUserId: member.profileUserId,
        permissions: { decisions: -1 },
      }),
    ).rejects.toThrow(ValidationError);
    await expect(
      updateProfileUserPermissions({
        user: admin,
        profileUserId: member.profileUserId,
        permissions: { decisions: 1.5 },
      }),
    ).rejects.toThrow(ValidationError);

    expect(await getStoredDirectPermissions(member.profileUserId)).toEqual({
      decisions: decisionPermission.REVIEW,
    });
  });

  it('refuses to grant permissions to the public sentinel', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile();
    const [sentinel] = await db
      .insert(profileUsers)
      .values({ authUserId: GLOBAL_USER_PUBLIC, profileId: profile.id })
      .returning({ id: profileUsers.id });
    if (!sentinel) {
      throw new Error('Expected the sentinel row');
    }

    await expect(
      updateProfileUserPermissions({
        user: { id: adminUser.authUserId },
        profileUserId: sentinel.id,
        permissions: { decisions: decisionPermission.VOTE },
      }),
    ).rejects.toThrow(ValidationError);

    expect(await getStoredDirectPermissions(sentinel.id)).toEqual({});
  });
});
