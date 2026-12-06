import { db, eq } from '@op/db/client';
import { profileUsers } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { setupInviteePhase } from '../../../test/helpers/phaseInviteeTestUtils';

describe.concurrent('listPhaseInvitees', () => {
  it('lists invitees oldest first', async ({ task, onTestFinished }) => {
    const { phase, adminCaller, createAccount } = await setupInviteePhase(
      task,
      onTestFinished,
    );
    const addedFirst = await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: (await createAccount()).email,
    });
    const addedSecond = await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: (await createAccount()).email,
    });
    // Pinned so the order cannot come from insertion order.
    await db
      .update(profileUsers)
      .set({ createdAt: '2000-01-01T00:00:00.000Z' })
      .where(eq(profileUsers.id, addedSecond.profileUserId));

    const { items } = await adminCaller.decision.listPhaseInvitees({
      phaseId: phase.id,
    });

    expect(items.map((invitee) => invitee.profileUserId)).toEqual([
      addedSecond.profileUserId,
      addedFirst.profileUserId,
    ]);
  });
});
