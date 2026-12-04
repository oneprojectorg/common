import { TestProfileUserDataManager } from '@op/common/testing';
import { EntityType } from '@op/db/schema';
import { permission } from 'access-zones';
import { describe, expect, it } from 'vitest';

import { updateProfileUserPermissions } from '../access/updateProfileUserPermissions';
import { getProfileIdsWithDecisionPermission } from './getProfileIdsWithDecisionPermission';
import { decisionPermission } from './permissions';

describe.concurrent('getProfileIdsWithDecisionPermission', () => {
  it('lists a member who holds the bit only through a direct permission, once, beside the role holders', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser, memberUsers } = await testData.createProfile({
      users: { admin: 1, member: 1 },
      type: EntityType.DECISION,
    });
    const [roleMember] = memberUsers;
    if (!roleMember) {
      throw new Error('Expected one member');
    }
    const admin = { id: adminUser.authUserId };
    const directReviewer = await testData.createMemberWithoutRole({
      profileId: profile.id,
    });
    const directVoter = await testData.createMemberWithoutRole({
      profileId: profile.id,
    });
    const otherZoneMember = await testData.createMemberWithoutRole({
      profileId: profile.id,
    });

    await Promise.all([
      updateProfileUserPermissions({
        user: admin,
        profileUserId: directReviewer.profileUserId,
        permissions: { decisions: decisionPermission.REVIEW },
      }),
      updateProfileUserPermissions({
        user: admin,
        profileUserId: directVoter.profileUserId,
        permissions: { decisions: decisionPermission.VOTE },
      }),
      // The same bit value in another zone is not a decisions permission.
      updateProfileUserPermissions({
        user: admin,
        profileUserId: otherZoneMember.profileUserId,
        permissions: { profile: decisionPermission.REVIEW },
      }),
      // The Member role already holds VOTE: the member must appear once.
      updateProfileUserPermissions({
        user: admin,
        profileUserId: roleMember.profileUserId,
        permissions: { decisions: decisionPermission.VOTE },
      }),
    ]);

    // No seeded role holds REVIEW, so only the direct grant can answer.
    expect(
      await getProfileIdsWithDecisionPermission({
        decisionProfileId: profile.id,
        permission: decisionPermission.REVIEW,
      }),
    ).toEqual([directReviewer.userProfileId]);

    const voterOrAdminProfileIds = await getProfileIdsWithDecisionPermission({
      decisionProfileId: profile.id,
      permission: permission.ADMIN | decisionPermission.VOTE,
    });
    expect([...voterOrAdminProfileIds].sort()).toEqual(
      [
        adminUser.userProfileId,
        roleMember.userProfileId,
        directVoter.userProfileId,
      ].sort(),
    );
  });
});
