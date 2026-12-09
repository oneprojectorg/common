import { Channels, decisionPermission } from '@op/common';
import { EntityType, ProcessStatus } from '@op/db/schema';
import { event } from '@op/events';
import { permission } from 'access-zones';
import { describe, expect, it } from 'vitest';

import {
  loadMemberGrants,
  loadPendingDecisionInvite,
  loadPendingDecisionInvites,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';
import {
  createAuthenticatedCaller,
  createChannelRecordingCaller,
} from '../../../test/supabase-utils';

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
    const { phase, adminCaller, decisionProfileId, addPhase, createAccount } =
      await setupInviteePhase(task, onTestFinished);
    const otherPhase = await addPhase();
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

  it('holds a place for an email with no account, and makes the person a member of the phase when they sign up and join the decision', async ({
    task,
    onTestFinished,
  }) => {
    const {
      phase,
      adminCaller,
      decisionProfileId,
      createNewcomer,
      listInvited,
    } = await setupInviteePhase(task, onTestFinished, 'voting');
    const newcomer = createNewcomer();
    await adminCaller.decision.updateDecisionInstance({
      instanceId: phase.processInstanceId,
      status: ProcessStatus.PUBLISHED,
    });

    const invitee = await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: newcomer.email,
    });

    // A live decision invites the person on sendPhaseInvites.
    expect(invitee).toMatchObject({
      email: newcomer.email.toLowerCase(),
      name: null,
      status: 'added',
    });
    expect(await listInvited(phase.id)).toEqual([invitee]);
    await adminCaller.decision.sendPhaseInvites({ phaseId: phase.id });

    const { authUserId } = await newcomer.signUp();
    const caller = await createAuthenticatedCaller(newcomer.email);
    // The person is shown the invite to the decision, and not the place held
    // for them on the phase.
    const shown = await caller.account.listUserInvites({ pending: true });
    expect(shown.map((invite) => invite.profileId)).toEqual([
      decisionProfileId,
    ]);

    // The place on the phase cannot be accepted on its own.
    const held = await loadPendingDecisionInvite({
      decisionProfileId: phase.profileId,
      email: newcomer.email,
    });
    await expect(
      caller.profile.acceptInvite({ inviteId: held.id }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });

    await caller.profile.acceptInvite({
      inviteId: (
        await loadPendingDecisionInvite({
          decisionProfileId,
          email: newcomer.email,
        })
      ).id,
    });

    expect(
      await loadMemberGrants({ profileId: phase.profileId, authUserId }),
    ).toMatchObject([
      {
        roleCount: 0,
        permissions: { decisions: permission.READ | decisionPermission.VOTE },
      },
    ]);
    expect(await listInvited(phase.id)).toMatchObject([
      { email: newcomer.email.toLowerCase(), status: 'joined' },
    ]);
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
      Channels.decisionInstance(phase.processInstanceId),
    ]);
  });

  it('refuses the place held on a phase as a proposal invite, and makes nobody a member of the phase', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, createNewcomer } = await setupInviteePhase(
      task,
      onTestFinished,
    );
    const newcomer = createNewcomer();
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: newcomer.email,
    });
    const { authUserId } = await newcomer.signUp();
    const caller = await createAuthenticatedCaller(newcomer.email);

    await expect(
      caller.decision.acceptProposalInvite({ profileId: phase.profileId }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });

    expect(
      await loadPendingDecisionInvites({
        decisionProfileId: phase.profileId,
        email: newcomer.email,
      }),
    ).toHaveLength(1);
    expect(
      await loadMemberGrants({ profileId: phase.profileId, authUserId }),
    ).toEqual([]);
  });

  it('shows the person no place held on a phase, asked for by entity type or not', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId, createNewcomer } =
      await setupInviteePhase(task, onTestFinished);
    const newcomer = createNewcomer();
    await adminCaller.decision.updateDecisionInstance({
      instanceId: phase.processInstanceId,
      status: ProcessStatus.PUBLISHED,
    });
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: newcomer.email,
    });
    await adminCaller.decision.sendPhaseInvites({ phaseId: phase.id });
    await newcomer.signUp();
    const caller = await createAuthenticatedCaller(newcomer.email);

    expect(
      await caller.account.listUserInvites({ entityType: EntityType.PHASE }),
    ).toEqual([]);
    expect(
      (await caller.account.listUserInvites({})).map(
        (invite) => invite.profileId,
      ),
    ).toEqual([decisionProfileId]);
  });
});
