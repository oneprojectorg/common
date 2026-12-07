import { Channels } from '@op/common';
import { db, eq } from '@op/db/client';
import { profileInvites } from '@op/db/schema';
import { setTimeout } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';

import {
  loadMemberGrants,
  loadPendingDecisionInvite,
  loadPendingDecisionInvites,
  serializeError,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';
import {
  createAuthenticatedCaller,
  createChannelRecordingCaller,
} from '../../../test/supabase-utils';

// Long enough for a call to reach the lock it waits on.
const STEP_MS = 500;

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
      email: invitee.email,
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

  it('refuses an email that is not on the phase, and removes nobody', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId, createMemberEmail } =
      await setupInviteePhase(task, onTestFinished);
    const onPhaseEmail = await createMemberEmail();
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: onPhaseEmail,
    });
    // A member of the decision, not of the phase.
    const offPhaseEmail = await createMemberEmail();

    await expect(
      adminCaller.decision.removePhaseInvitee({
        phaseId: phase.id,
        email: offPhaseEmail,
      }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });

    const { items } = await adminCaller.decision.listPhaseInvitees({
      phaseId: phase.id,
    });
    expect(items.map((invitee) => invitee.email)).toEqual([onPhaseEmail]);
    expect(
      await db.query.profileUsers.findMany({
        where: { profileId: decisionProfileId, email: offPhaseEmail },
        columns: { id: true },
      }),
    ).toHaveLength(1);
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

    const error = await adminCaller.decision
      .removePhaseInvitee({ phaseId: phase.id, email })
      .catch((caught: unknown) => caught);

    expect(error).toMatchObject({ cause: { name: 'NotFoundError' } });
    expect(JSON.stringify(serializeError(error)).toLowerCase()).not.toContain(
      email.toLowerCase(),
    );
  });

  it('takes a newcomer off the phase when the remove runs while their accept of the decision invite is under way', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId, createNewcomer } =
      await setupInviteePhase(task, onTestFinished);
    const newcomer = createNewcomer();
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: newcomer.email,
    });
    const { authUserId } = await newcomer.signUp();
    const [invite, held] = await Promise.all([
      loadPendingDecisionInvite({ decisionProfileId, email: newcomer.email }),
      loadPendingDecisionInvite({
        decisionProfileId: phase.profileId,
        email: newcomer.email,
      }),
    ]);
    const caller = await createAuthenticatedCaller(newcomer.email);

    // The place held on the phase is locked, so the accept stops at it and the
    // remove starts in the middle of the accept.
    const { settled } = await db.transaction(async (tx) => {
      await tx
        .select({ id: profileInvites.id })
        .from(profileInvites)
        .where(eq(profileInvites.id, held.id))
        .for('update');
      const accept = caller.profile.acceptInvite({ inviteId: invite.id });
      await setTimeout(STEP_MS);
      const remove = adminCaller.decision.removePhaseInvitee({
        phaseId: phase.id,
        email: newcomer.email,
      });
      const settled = Promise.allSettled([remove, accept]);
      await setTimeout(STEP_MS);
      // Wrapped: a returned promise would be awaited before the commit.
      return { settled };
    });
    const [removed, accepted] = await settled;

    expect([removed.status, accepted.status]).toEqual([
      'fulfilled',
      'fulfilled',
    ]);
    expect(
      await loadMemberGrants({ profileId: phase.profileId, authUserId }),
    ).toEqual([]);
    expect(
      await loadPendingDecisionInvites({
        decisionProfileId: phase.profileId,
        email: newcomer.email,
      }),
    ).toEqual([]);
    expect(
      await loadMemberGrants({ profileId: decisionProfileId, authUserId }),
    ).toHaveLength(1);
  });
});
