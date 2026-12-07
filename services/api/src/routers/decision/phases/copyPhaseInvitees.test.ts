import { Channels, decisionPermission } from '@op/common';
import { permission } from 'access-zones';
import { describe, expect, it } from 'vitest';

import {
  deletePendingDecisionInvites,
  loadMemberGrants,
  loadPendingDecisionInvites,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';
import { createChannelRecordingCaller } from '../../../test/supabase-utils';

describe.concurrent('copyPhaseInvitees', () => {
  it('adds the invitees of the source phase that the phase lacks, with the permissions of the phase itself', async ({
    task,
    onTestFinished,
  }) => {
    const {
      phase: source,
      adminEmail,
      adminCaller,
      decisionProfileId,
      addPhase,
      createAccount,
    } = await setupInviteePhase(task, onTestFinished, 'voting');
    const target = await addPhase();

    const onBoth = await createAccount();
    const onSourceOnly = await createAccount();
    for (const account of [onBoth, onSourceOnly]) {
      await adminCaller.decision.addPhaseInvitee({
        phaseId: source.id,
        email: account.email,
      });
    }
    await adminCaller.decision.addPhaseInvitee({
      phaseId: target.id,
      email: onBoth.email,
    });
    const [existing] = await loadMemberGrants({
      profileId: target.profileId,
      authUserId: onBoth.authUserId,
    });
    const { caller, mutationChannels } =
      await createChannelRecordingCaller(adminEmail);

    const result = await caller.decision.copyPhaseInvitees({
      phaseId: target.id,
      sourcePhaseId: source.id,
    });

    expect(result).toEqual({ addedCount: 1 });
    expect(mutationChannels).toEqual([
      Channels.profileMembers(target.profileId),
      Channels.profileMembers(decisionProfileId),
      Channels.decisionInstance(target.processInstanceId),
    ]);
    expect(
      await loadMemberGrants({
        profileId: target.profileId,
        authUserId: onBoth.authUserId,
      }),
    ).toMatchObject([{ profileUserId: existing?.profileUserId }]);
    // The source is a voting phase; the copy grants what a collect phase gives.
    expect(
      await loadMemberGrants({
        profileId: target.profileId,
        authUserId: onSourceOnly.authUserId,
      }),
    ).toMatchObject([
      {
        roleCount: 0,
        permissions: {
          decisions: permission.READ | decisionPermission.SUBMIT_PROPOSALS,
        },
      },
    ]);

    expect(
      await adminCaller.decision.copyPhaseInvitees({
        phaseId: target.id,
        sourcePhaseId: source.id,
      }),
    ).toEqual({ addedCount: 0 });
  });

  it('invites to the decision each source invitee whose decision invite was deleted, added now or already on the phase', async ({
    task,
    onTestFinished,
  }) => {
    const {
      phase: source,
      adminCaller,
      decisionProfileId,
      addPhase,
      createAccount,
    } = await setupInviteePhase(task, onTestFinished);
    const target = await addPhase();

    const onBoth = await createAccount();
    const onSourceOnly = await createAccount();
    for (const account of [onBoth, onSourceOnly]) {
      await adminCaller.decision.addPhaseInvitee({
        phaseId: source.id,
        email: account.email,
      });
    }
    await adminCaller.decision.addPhaseInvitee({
      phaseId: target.id,
      email: onBoth.email,
    });
    const [existing] = await loadMemberGrants({
      profileId: target.profileId,
      authUserId: onBoth.authUserId,
    });
    for (const account of [onBoth, onSourceOnly]) {
      await deletePendingDecisionInvites({
        decisionProfileId,
        email: account.email,
      });
    }

    const result = await adminCaller.decision.copyPhaseInvitees({
      phaseId: target.id,
      sourcePhaseId: source.id,
    });

    expect(result).toEqual({ addedCount: 1 });
    expect(
      await loadMemberGrants({
        profileId: target.profileId,
        authUserId: onBoth.authUserId,
      }),
    ).toMatchObject([{ profileUserId: existing?.profileUserId }]);
    for (const account of [onBoth, onSourceOnly]) {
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
    }
  });

  it('invites to the decision the people an earlier copy added and did not invite, and adds nobody', async ({
    task,
    onTestFinished,
  }) => {
    const {
      phase: source,
      adminEmail,
      adminCaller,
      decisionProfileId,
      addPhase,
      createAccount,
    } = await setupInviteePhase(task, onTestFinished);
    const target = await addPhase();
    const account = await createAccount();
    await adminCaller.decision.addPhaseInvitee({
      phaseId: source.id,
      email: account.email,
    });
    await adminCaller.decision.copyPhaseInvitees({
      phaseId: target.id,
      sourcePhaseId: source.id,
    });
    // What a copy leaves when its invite step fails: on the phase, not invited.
    await deletePendingDecisionInvites({
      decisionProfileId,
      email: account.email,
    });
    const { caller, mutationChannels } =
      await createChannelRecordingCaller(adminEmail);

    const result = await caller.decision.copyPhaseInvitees({
      phaseId: target.id,
      sourcePhaseId: source.id,
    });

    expect(result).toEqual({ addedCount: 0 });
    expect(
      await loadPendingDecisionInvites({
        decisionProfileId,
        email: account.email,
      }),
    ).toHaveLength(1);
    expect(
      await loadMemberGrants({
        profileId: target.profileId,
        authUserId: account.authUserId,
      }),
    ).toHaveLength(1);
    expect(mutationChannels).toEqual([
      Channels.profileMembers(target.profileId),
      Channels.profileMembers(decisionProfileId),
      Channels.decisionInstance(target.processInstanceId),
    ]);
  });

  it('refuses a source phase of another decision', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupInviteePhase(
      task,
      onTestFinished,
    );
    const other = await setupInviteePhase(
      { id: `${task.id}-other` },
      onTestFinished,
    );
    await other.adminCaller.decision.addPhaseInvitee({
      phaseId: other.phase.id,
      email: (await other.createAccount()).email,
    });

    await expect(
      adminCaller.decision.copyPhaseInvitees({
        phaseId: phase.id,
        sourcePhaseId: other.phase.id,
      }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });

    expect(
      await adminCaller.decision.listPhaseInvitees({ phaseId: phase.id }),
    ).toEqual({ items: [] });
  });

  it('copies the place held for an email with no account', async ({
    task,
    onTestFinished,
  }) => {
    const {
      phase: source,
      adminCaller,
      addPhase,
      createNewcomer,
    } = await setupInviteePhase(task, onTestFinished);
    const target = await addPhase();
    const newcomer = createNewcomer();
    await adminCaller.decision.addPhaseInvitee({
      phaseId: source.id,
      email: newcomer.email,
    });

    expect(
      await adminCaller.decision.copyPhaseInvitees({
        phaseId: target.id,
        sourcePhaseId: source.id,
      }),
    ).toEqual({ addedCount: 1 });
    expect(
      (await adminCaller.decision.listPhaseInvitees({ phaseId: target.id }))
        .items,
    ).toMatchObject([
      { email: newcomer.email.toLowerCase(), status: 'invited' },
    ]);
  });
});
