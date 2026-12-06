import { Channels } from '@op/common';
import { getPresetRules } from '@op/common/client';
import { event } from '@op/events';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  loadPendingDecisionInvites,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';
import { createChannelRecordingCaller } from '../../../test/supabase-utils';

describe.concurrent('addPhaseInvitee', () => {
  it('sends no decision invite to a person who is already a member of the decision', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId, createMemberEmail } =
      await setupInviteePhase(task, onTestFinished);
    const memberEmail = await createMemberEmail();

    const invitee = await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: memberEmail,
    });

    expect(invitee.status).toBe('joined');
    expect(
      await loadPendingDecisionInvites({
        decisionProfileId,
        email: memberEmail,
      }),
    ).toEqual([]);
  });

  it('keeps one decision invite and fails neither call when the person is added to two phases at once', async ({
    task,
    onTestFinished,
  }) => {
    const {
      phase,
      adminCaller,
      decisionProfileId,
      trackProfileForCleanup,
      createAccount,
    } = await setupInviteePhase(task, onTestFinished);
    const otherPhase = await adminCaller.decision.createPhase({
      instanceId: phase.processInstanceId,
      name: 'Collect',
      sortOrder: 1,
      data: { rules: getPresetRules('submissions') },
    });
    trackProfileForCleanup(otherPhase.profileId);
    const account = await createAccount();

    const invitees = await Promise.all(
      [phase.id, otherPhase.id].map((phaseId) =>
        adminCaller.decision.addPhaseInvitee({
          phaseId,
          email: account.email,
        }),
      ),
    );

    expect(invitees.map((invitee) => invitee.status)).toEqual([
      'invited',
      'invited',
    ]);
    expect(
      await loadPendingDecisionInvites({
        decisionProfileId,
        email: account.email,
      }),
    ).toHaveLength(1);
  });

  it('queues the decision invite of a draft decision and sends no email', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId, createAccount } =
      await setupInviteePhase(task, onTestFinished);
    const account = await createAccount();

    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });

    const invites = await loadPendingDecisionInvites({
      decisionProfileId,
      email: account.email,
    });
    expect(invites).toHaveLength(1);
    expect(invites[0]).toMatchObject({ accessRoleId: null, notifiedAt: null });
    expect(event.send).not.toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          invitations: expect.arrayContaining([
            expect.objectContaining({ email: account.email.toLowerCase() }),
          ]),
        }),
      }),
    );
  });

  it('refuses an email that no account uses, and adds nobody', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId } = await setupInviteePhase(
      task,
      onTestFinished,
    );
    const email = `nobody-${randomUUID()}@example.test`;

    await expect(
      adminCaller.decision.addPhaseInvitee({ phaseId: phase.id, email }),
    ).rejects.toMatchObject({
      cause: { name: 'NoAccountError', errorCode: 'NO_ACCOUNT' },
    });

    expect(
      await adminCaller.decision.listPhaseInvitees({ phaseId: phase.id }),
    ).toEqual({ items: [] });
    expect(
      await loadPendingDecisionInvites({ decisionProfileId, email }),
    ).toEqual([]);
  });

  it('broadcasts on the member channels of the phase and of the decision', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminEmail, decisionProfileId, createAccount } =
      await setupInviteePhase(task, onTestFinished);
    const account = await createAccount();
    const { caller, mutationChannels } =
      await createChannelRecordingCaller(adminEmail);

    await caller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });

    expect(mutationChannels).toEqual([
      Channels.profileMembers(phase.profileId),
      Channels.profileMembers(decisionProfileId),
    ]);
  });
});
