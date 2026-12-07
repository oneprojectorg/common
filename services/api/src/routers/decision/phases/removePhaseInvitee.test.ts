import { Channels } from '@op/common';
import { db } from '@op/db/client';
import { describe, expect, it } from 'vitest';

import {
  loadMemberGrants,
  loadPendingDecisionInvites,
  serializeError,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';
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
      email: invitee.email,
    });

    expect(mutationChannels).toEqual([
      Channels.profileMembers(phase.profileId),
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
});
