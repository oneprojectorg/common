import { Channels } from '@op/common';
import { db } from '@op/db/client';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  loadMemberGrants,
  loadPendingDecisionInvites,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';
import { createUnauthenticatedCaller } from '../../../test/helpers/phaseTestUtils';
import { createChannelRecordingCaller } from '../../../test/supabase-utils';

describe.concurrent('removePhaseInvitee', () => {
  it('takes the person off the phase and leaves their decision invite', async ({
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
    const { caller, mutationChannels } =
      await createChannelRecordingCaller(adminEmail);

    await caller.decision.removePhaseInvitee({
      phaseId: phase.id,
      profileUserId: invitee.profileUserId,
    });

    expect(mutationChannels).toEqual([
      Channels.profileMembers(phase.profileId),
      Channels.decisionInstance(phase.processInstanceId),
    ]);
    expect(
      await loadMemberGrants({
        profileId: phase.profileId,
        authUserId: account.authUserId,
      }),
    ).toEqual([]);
    expect(
      await loadPendingDecisionInvites({
        decisionProfileId,
        email: account.email,
      }),
    ).toHaveLength(1);
  });

  it('refuses a profile user who is not on the phase, and removes nobody', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId, createMemberEmail } =
      await setupInviteePhase(task, onTestFinished);
    const memberEmail = await createMemberEmail();
    const { profileUserId: phaseProfileUserId } =
      await adminCaller.decision.addPhaseInvitee({
        phaseId: phase.id,
        email: memberEmail,
      });
    // The same person's membership of the decision, not of the phase.
    const decisionProfileUser = await db.query.profileUsers.findFirst({
      where: { profileId: decisionProfileId, email: memberEmail },
      columns: { id: true },
    });
    if (!decisionProfileUser) {
      throw new Error('Expected the member on the decision');
    }

    await expect(
      adminCaller.decision.removePhaseInvitee({
        phaseId: phase.id,
        profileUserId: decisionProfileUser.id,
      }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });

    const { items } = await adminCaller.decision.listPhaseInvitees({
      phaseId: phase.id,
    });
    expect(items.map((invitee) => invitee.profileUserId)).toEqual([
      phaseProfileUserId,
    ]);
    expect(
      await db.query.profileUsers.findFirst({
        where: { id: decisionProfileUser.id },
        columns: { id: true },
      }),
    ).toEqual({ id: decisionProfileUser.id });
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
      memberCaller.decision.removePhaseInvitee({
        phaseId: phase.id,
        profileUserId: invitee.profileUserId,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });

    expect(
      (await adminCaller.decision.listPhaseInvitees({ phaseId: phase.id }))
        .items,
    ).toHaveLength(1);
  });

  it('requires authentication', async () => {
    const caller = await createUnauthenticatedCaller();

    await expect(
      caller.decision.removePhaseInvitee({
        phaseId: randomUUID(),
        profileUserId: randomUUID(),
      }),
    ).rejects.toMatchObject({
      cause: { name: 'AccessTierError', callerTier: 'none' },
    });
  });
});
