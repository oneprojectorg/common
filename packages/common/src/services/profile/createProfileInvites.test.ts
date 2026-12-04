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

/**
 * A decision whose admin is the requester. `createInvitee` makes a standalone
 * user and tracks the invite it is about to receive for cleanup.
 */
const setUpDecision = async ({
  taskId,
  onTestFinished,
  status,
}: {
  taskId: string;
  onTestFinished: (fn: () => void | Promise<void>) => void;
  status?: ProcessStatus;
}) => {
  const decisionData = new TestDecisionsDataManager(taskId, onTestFinished);
  const testData = new TestProfileUserDataManager(taskId, onTestFinished);
  const setup = await decisionData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    status,
  });
  const profileId = setup.instance.profileId;

  return {
    profileId,
    requester: {
      requesterProfileId: await getIndividualProfileId(setup.user.id),
      user: setup.user,
    },
    createInvitee: async () => {
      const invitee = await testData.createStandaloneUser();
      testData.trackProfileInvite(invitee.email, profileId);
      return invitee;
    },
  };
};

describe.concurrent('createProfileInvites, for an invitation without a role', () => {
  it('stores no role and the granted permissions', async ({
    task,
    onTestFinished,
  }) => {
    const { profileId, requester, createInvitee } = await setUpDecision({
      taskId: task.id,
      onTestFinished,
    });
    const invitee = await createInvitee();

    const permissions = {
      profile: permission.READ,
      decisions: permission.READ | decisionPermission.VOTE,
    };

    const result = await createProfileInvites({
      invitations: [{ email: invitee.email, permissions }],
      profileId,
      ...requester,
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
    const { profileId, requester, createInvitee } = await setUpDecision({
      taskId: task.id,
      onTestFinished,
    });
    const invitee = await createInvitee();

    await expect(
      createProfileInvites({
        invitations: [
          {
            email: invitee.email,
            permissions: { noSuchZone: permission.READ },
          },
        ],
        profileId,
        ...requester,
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
    const { profileId, requester, createInvitee } = await setUpDecision({
      taskId: task.id,
      onTestFinished,
      status: ProcessStatus.DRAFT,
    });

    const readerInvitee = await createInvitee();
    const adminInvitee = await createInvitee();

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
      ...requester,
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
