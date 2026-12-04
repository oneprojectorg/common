import { Channels, decisionPermission } from '@op/common';
import { permission } from 'access-zones';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  loadMemberGrants,
  loadPendingDecisionInvites,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';
import { createUnauthenticatedCaller } from '../../../test/helpers/phaseTestUtils';
import { createChannelRecordingCaller } from '../../../test/supabase-utils';

describe.concurrent('addPhaseInvitee', () => {
  it('makes the person a member of the phase with read and the action of the phase, and no role', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, createAccount } = await setupInviteePhase(
      task,
      onTestFinished,
      'voting',
    );
    const account = await createAccount();

    const invitee = await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      // The account is found whatever the case of the address.
      email: account.email.toUpperCase(),
    });

    expect(invitee).toMatchObject({
      email: account.email,
      status: 'invited',
      profile: { id: account.userProfileId },
    });
    expect(
      await loadMemberGrants({
        profileId: phase.profileId,
        authUserId: account.authUserId,
      }),
    ).toEqual([
      {
        profileUserId: invitee.profileUserId,
        roleCount: 0,
        permissions: { decisions: permission.READ | decisionPermission.VOTE },
      },
    ]);
  });

  it('invites a person who is not a member of the decision to it with read-only access and no role', async ({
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
    expect(invites[0]).toMatchObject({
      accessRoleId: null,
      metadata: {
        permissions: { profile: permission.READ, decisions: permission.READ },
      },
    });
    // Not a member of the decision until the invite is accepted.
    expect(
      await loadMemberGrants({
        profileId: decisionProfileId,
        authUserId: account.authUserId,
      }),
    ).toEqual([]);
  });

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

  it('keeps one member and one decision invite when the person is added twice', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId, createAccount } =
      await setupInviteePhase(task, onTestFinished, 'review');
    const account = await createAccount();

    const first = await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });
    const second = await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });

    expect(second.profileUserId).toBe(first.profileUserId);
    expect(
      await loadMemberGrants({
        profileId: phase.profileId,
        authUserId: account.authUserId,
      }),
    ).toEqual([
      {
        profileUserId: first.profileUserId,
        roleCount: 0,
        permissions: { decisions: permission.READ | decisionPermission.REVIEW },
      },
    ]);
    expect(
      await loadPendingDecisionInvites({
        decisionProfileId,
        email: account.email,
      }),
    ).toHaveLength(1);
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
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });

    expect(
      await adminCaller.decision.listPhaseInvitees({ phaseId: phase.id }),
    ).toEqual({ items: [] });
    expect(
      await loadPendingDecisionInvites({ decisionProfileId, email }),
    ).toEqual([]);
  });

  it('refuses a member of the decision who does not administer it', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, createMemberCaller, createAccount } =
      await setupInviteePhase(task, onTestFinished);
    const account = await createAccount();
    const memberCaller = await createMemberCaller();

    await expect(
      memberCaller.decision.addPhaseInvitee({
        phaseId: phase.id,
        email: account.email,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });

    expect(
      await loadMemberGrants({
        profileId: phase.profileId,
        authUserId: account.authUserId,
      }),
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

  it('requires authentication', async () => {
    const caller = await createUnauthenticatedCaller();

    await expect(
      caller.decision.addPhaseInvitee({
        phaseId: randomUUID(),
        email: 'gate@example.test',
      }),
    ).rejects.toMatchObject({
      cause: { name: 'AccessTierError', callerTier: 'none' },
    });
  });
});
