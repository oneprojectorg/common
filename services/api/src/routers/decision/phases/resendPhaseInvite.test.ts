import { ProcessStatus } from '@op/db/schema';
import { event } from '@op/events';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import {
  loadPendingDecisionInvites,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';
import { createUnauthenticatedCaller } from '../../../test/helpers/phaseTestUtils';

describe.concurrent('resendPhaseInvite', () => {
  // This test asserts on the global event.send mock, so it must run
  // sequentially to avoid race conditions with other tests
  it.sequential('sends the pending decision invite of the invitee again once the decision is published', async ({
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
    const [invite] = await loadPendingDecisionInvites({
      decisionProfileId,
      email: account.email,
    });
    if (!invite) {
      throw new Error('Expected a pending decision invite');
    }

    // A draft sends its invites on publish, so there is nothing to resend.
    await expect(
      adminCaller.decision.resendPhaseInvite({
        phaseId: phase.id,
        profileUserId: invitee.profileUserId,
      }),
    ).rejects.toMatchObject({ cause: { name: 'ConflictError' } });

    await adminCaller.decision.updateDecisionInstance({
      instanceId: phase.processInstanceId,
      status: ProcessStatus.PUBLISHED,
    });
    vi.mocked(event.send).mockClear();

    await adminCaller.decision.resendPhaseInvite({
      phaseId: phase.id,
      profileUserId: invitee.profileUserId,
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
  });

  it('refuses an invitee who has no pending decision invite', async ({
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
        profileUserId: invitee.profileUserId,
      }),
    ).rejects.toMatchObject({
      cause: {
        name: 'ConflictError',
        message: 'This person has no pending invite to resend',
      },
    });
  });

  it('refuses a member of the decision who does not administer it', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, createMemberCaller, createAccount } =
      await setupInviteePhase(task, onTestFinished);
    const invitee = await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: (await createAccount()).email,
    });
    const memberCaller = await createMemberCaller();

    await expect(
      memberCaller.decision.resendPhaseInvite({
        phaseId: phase.id,
        profileUserId: invitee.profileUserId,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });

  it('requires authentication', async () => {
    const caller = await createUnauthenticatedCaller();

    await expect(
      caller.decision.resendPhaseInvite({
        phaseId: randomUUID(),
        profileUserId: randomUUID(),
      }),
    ).rejects.toMatchObject({
      cause: { name: 'AccessTierError', callerTier: 'none' },
    });
  });
});
