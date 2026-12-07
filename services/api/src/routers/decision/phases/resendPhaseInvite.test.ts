import { Channels } from '@op/common';
import { ProcessStatus } from '@op/db/schema';
import { event } from '@op/events';
import { describe, expect, it, vi } from 'vitest';

import {
  deletePendingDecisionInvites,
  loadPendingDecisionInvite,
  loadPendingDecisionInvites,
  serializeError,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';
import { createChannelRecordingCaller } from '../../../test/supabase-utils';

describe.concurrent('resendPhaseInvite', () => {
  // Asserts on the global event.send mock, so it must not run beside a sender.
  it(
    'sends the pending decision invite of the invitee again once the decision is published',
    { concurrent: false },
    async ({ task, onTestFinished }) => {
      const { phase, adminCaller, decisionProfileId, createAccount } =
        await setupInviteePhase(task, onTestFinished);
      const account = await createAccount();
      const invitee = await adminCaller.decision.addPhaseInvitee({
        phaseId: phase.id,
        email: account.email,
      });
      const invite = await loadPendingDecisionInvite({
        decisionProfileId,
        email: account.email,
      });

      // A draft sends its invites on publish, so there is nothing to resend.
      await expect(
        adminCaller.decision.resendPhaseInvite({
          phaseId: phase.id,
          email: invitee.email,
        }),
      ).rejects.toMatchObject({ cause: { name: 'ConflictError' } });

      await adminCaller.decision.updateDecisionInstance({
        instanceId: phase.processInstanceId,
        status: ProcessStatus.PUBLISHED,
      });
      vi.mocked(event.send).mockClear();

      await adminCaller.decision.resendPhaseInvite({
        phaseId: phase.id,
        email: invitee.email,
      });

      expect(event.send).toHaveBeenCalledTimes(1);
      expect(event.send).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            inviteIds: [invite.id],
            invitations: [
              expect.objectContaining({ email: account.email.toLowerCase() }),
            ],
          }),
        }),
      );
    },
  );

  it('invites the person to the decision again when their invite was deleted, and broadcasts on the decision channel', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminEmail, adminCaller, decisionProfileId, createAccount } =
      await setupInviteePhase(task, onTestFinished);
    const account = await createAccount();
    const invitee = await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });
    await adminCaller.decision.updateDecisionInstance({
      instanceId: phase.processInstanceId,
      status: ProcessStatus.PUBLISHED,
    });
    await deletePendingDecisionInvites({
      decisionProfileId,
      email: account.email,
    });
    const { caller, mutationChannels } =
      await createChannelRecordingCaller(adminEmail);

    await caller.decision.resendPhaseInvite({
      phaseId: phase.id,
      email: invitee.email,
    });

    const invites = await loadPendingDecisionInvites({
      decisionProfileId,
      email: account.email,
    });
    expect(invites).toHaveLength(1);
    expect(invites[0]?.accessRoleId).toBeNull();
    expect(event.send).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          inviteIds: [invites[0]?.id],
          invitations: [
            expect.objectContaining({ email: account.email.toLowerCase() }),
          ],
        }),
      }),
    );
    expect(mutationChannels).toEqual([
      Channels.profileMembers(decisionProfileId),
    ]);
  });

  it('refuses while the decision is a draft, and invites nobody', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId, createAccount } =
      await setupInviteePhase(task, onTestFinished);
    const account = await createAccount();
    const invitee = await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });
    await deletePendingDecisionInvites({
      decisionProfileId,
      email: account.email,
    });

    await expect(
      adminCaller.decision.resendPhaseInvite({
        phaseId: phase.id,
        email: invitee.email,
      }),
    ).rejects.toMatchObject({ cause: { name: 'ConflictError' } });

    expect(
      await loadPendingDecisionInvites({
        decisionProfileId,
        email: account.email,
      }),
    ).toEqual([]);
  });

  it('refuses an invitee who has already joined the decision', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, createMemberEmail } = await setupInviteePhase(
      task,
      onTestFinished,
    );
    // Already a member of the decision, so adding them invites nobody.
    const invitee = await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: await createMemberEmail(),
    });
    await adminCaller.decision.updateDecisionInstance({
      instanceId: phase.processInstanceId,
      status: ProcessStatus.PUBLISHED,
    });

    await expect(
      adminCaller.decision.resendPhaseInvite({
        phaseId: phase.id,
        email: invitee.email,
      }),
    ).rejects.toMatchObject({
      cause: {
        name: 'ConflictError',
        message: 'This person has already joined the decision',
      },
    });
  });

  it('refuses a profile user who is on another phase of the decision', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, addPhase, createAccount } =
      await setupInviteePhase(task, onTestFinished);
    const otherPhase = await addPhase();
    const otherPhaseInvitee = await adminCaller.decision.addPhaseInvitee({
      phaseId: otherPhase.id,
      email: (await createAccount()).email,
    });
    await adminCaller.decision.updateDecisionInstance({
      instanceId: phase.processInstanceId,
      status: ProcessStatus.PUBLISHED,
    });

    await expect(
      adminCaller.decision.resendPhaseInvite({
        phaseId: phase.id,
        email: otherPhaseInvitee.email,
      }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });
  });

  it('names no email in the error for a person who is not on the phase', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, createAccount } = await setupInviteePhase(
      task,
      onTestFinished,
    );
    const { email } = await createAccount();
    await adminCaller.decision.updateDecisionInstance({
      instanceId: phase.processInstanceId,
      status: ProcessStatus.PUBLISHED,
    });

    const error = await adminCaller.decision
      .resendPhaseInvite({ phaseId: phase.id, email })
      .catch((caught: unknown) => caught);

    expect(error).toMatchObject({ cause: { name: 'NotFoundError' } });
    expect(JSON.stringify(serializeError(error)).toLowerCase()).not.toContain(
      email.toLowerCase(),
    );
  });
});
