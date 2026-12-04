import {
  TestDecisionsDataManager,
  TestProfileUserDataManager,
} from '@op/common/testing';
import { db } from '@op/db/client';
import { ProcessStatus } from '@op/db/schema';
import { event } from '@op/events';
import { permission } from 'access-zones';
import { describe, expect, it, vi } from 'vitest';

import { getIndividualProfileId } from '../access';
import { decisionPermission } from '../decision/permissions';
import { createProfileInvites } from './inviteUsersToProfile';

describe.concurrent('createProfileInvites, for an invitation without a role', () => {
  it('stores no role and the granted permissions', async ({
    task,
    onTestFinished,
  }) => {
    const decisionData = new TestDecisionsDataManager(task.id, onTestFinished);
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const setup = await decisionData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const profileId = setup.instance.profileId;
    const invitee = await testData.createStandaloneUser();
    testData.trackProfileInvite(invitee.email, profileId);

    const permissions = {
      profile: permission.READ,
      decisions: permission.READ | decisionPermission.VOTE,
    };

    const result = await createProfileInvites({
      invitations: [{ email: invitee.email, permissions }],
      profileId,
      requesterProfileId: await getIndividualProfileId(setup.user.id),
      user: setup.user,
    });

    expect(result.details.successful).toEqual([invitee.email.toLowerCase()]);

    const invite = await db.query.profileInvites.findFirst({
      where: { profileId, email: invitee.email.toLowerCase() },
    });
    expect(invite?.accessRoleId).toBeNull();
    expect(invite?.metadata).toEqual({ permissions });
  });

  it('refuses an unknown zone name, and stores nothing', async ({
    task,
    onTestFinished,
  }) => {
    const decisionData = new TestDecisionsDataManager(task.id, onTestFinished);
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const setup = await decisionData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const profileId = setup.instance.profileId;
    const invitee = await testData.createStandaloneUser();
    testData.trackProfileInvite(invitee.email, profileId);

    await expect(
      createProfileInvites({
        invitations: [
          {
            email: invitee.email,
            permissions: { noSuchZone: permission.READ },
          },
        ],
        profileId,
        requesterProfileId: await getIndividualProfileId(setup.user.id),
        user: setup.user,
      }),
    ).rejects.toMatchObject({ name: 'ValidationError' });

    const invites = await db.query.profileInvites.findMany({
      where: { profileId },
    });
    expect(invites).toHaveLength(0);
  });

  // Asserts on the global event.send mock, so it must not run beside a test
  // that sends.
  it.sequential('queues the invite during a draft unless it grants decisions admin', async ({
    task,
    onTestFinished,
  }) => {
    const decisionData = new TestDecisionsDataManager(task.id, onTestFinished);
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const setup = await decisionData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.DRAFT,
    });
    const profileId = setup.instance.profileId;

    const readerInvitee = await testData.createStandaloneUser();
    const adminInvitee = await testData.createStandaloneUser();
    testData.trackProfileInvite(readerInvitee.email, profileId);
    testData.trackProfileInvite(adminInvitee.email, profileId);

    vi.mocked(event.send).mockClear();

    await createProfileInvites({
      invitations: [
        {
          email: readerInvitee.email,
          permissions: { decisions: permission.READ },
        },
        {
          email: adminInvitee.email,
          permissions: { decisions: permission.READ | permission.ADMIN },
        },
      ],
      profileId,
      requesterProfileId: await getIndividualProfileId(setup.user.id),
      user: setup.user,
    });

    expect(event.send).toHaveBeenCalledTimes(1);
    expect(event.send).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          invitations: [
            expect.objectContaining({
              email: adminInvitee.email.toLowerCase(),
            }),
          ],
        }),
      }),
    );
  });
});
