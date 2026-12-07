import { Channels } from '@op/common';
import { describe, expect, it } from 'vitest';

import {
  deletePendingDecisionInvites,
  loadMemberGrants,
  loadPendingDecisionInvite,
  loadPendingDecisionInvites,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';
import {
  createAuthenticatedCaller,
  createChannelRecordingCaller,
} from '../../../test/supabase-utils';

describe.concurrent('profile.removeUser on a decision', () => {
  it('takes the removed member off every phase of the decision, and off no phase of another decision', async ({
    task,
    onTestFinished,
  }) => {
    const {
      phase,
      adminEmail,
      adminCaller,
      decisionProfileId,
      addPhase,
      createAccount,
    } = await setupInviteePhase(task, onTestFinished);
    const secondPhase = await addPhase();
    const other = await setupInviteePhase(
      { id: `${task.id}-other` },
      onTestFinished,
    );
    const account = await createAccount();
    onTestFinished(() =>
      deletePendingDecisionInvites({
        decisionProfileId: other.decisionProfileId,
        email: account.email,
      }),
    );
    for (const phaseId of [phase.id, secondPhase.id]) {
      await adminCaller.decision.addPhaseInvitee({
        phaseId,
        email: account.email,
      });
    }
    await other.adminCaller.decision.addPhaseInvitee({
      phaseId: other.phase.id,
      email: account.email,
    });
    const invite = await loadPendingDecisionInvite({
      decisionProfileId,
      email: account.email,
    });
    const invitee = await createAuthenticatedCaller(account.email);
    await invitee.profile.acceptInvite({ inviteId: invite.id });
    const loadGrants = (profileId: string) =>
      loadMemberGrants({ profileId, authUserId: account.authUserId });
    const [membership] = await loadGrants(decisionProfileId);
    if (!membership) {
      throw new Error('Expected the person to have joined the decision');
    }
    expect(await loadGrants(phase.profileId)).toHaveLength(1);
    expect(await loadGrants(secondPhase.profileId)).toHaveLength(1);
    const { caller, mutationChannels } =
      await createChannelRecordingCaller(adminEmail);

    await caller.profile.removeUser({
      profileUserId: membership.profileUserId,
    });

    expect(await loadGrants(decisionProfileId)).toEqual([]);
    expect(await loadGrants(phase.profileId)).toEqual([]);
    expect(await loadGrants(secondPhase.profileId)).toEqual([]);
    expect(await loadGrants(other.phase.profileId)).toHaveLength(1);
    expect(
      await loadPendingDecisionInvites({
        decisionProfileId: other.decisionProfileId,
        email: account.email,
      }),
    ).toHaveLength(1);
    expect(mutationChannels).toHaveLength(3);
    expect(new Set(mutationChannels)).toEqual(
      new Set([
        Channels.profileMembers(decisionProfileId),
        Channels.profileMembers(phase.profileId),
        Channels.profileMembers(secondPhase.profileId),
      ]),
    );
  });
});
