import { and, db, eq } from '@op/db/client';
import { profileUsers } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { setupInviteePhase } from '../../../test/helpers/phaseInviteeTestUtils';

describe.concurrent('listPhaseInvitees', () => {
  it('lists invitees oldest first', async ({ task, onTestFinished }) => {
    const { phase, adminCaller, createAccount, listInvited } =
      await setupInviteePhase(task, onTestFinished);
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
      .where(
        and(
          eq(profileUsers.profileId, phase.profileId),
          eq(profileUsers.email, addedSecond.email),
        ),
      );

    expect((await listInvited(phase.id)).map(({ email }) => email)).toEqual([
      addedSecond.email,
      addedFirst.email,
    ]);
  });

  it('lists a person who takes part through what they hold on the decision as a participant, invited or not', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, addPhase, createAccount, createMemberEmail } =
      await setupInviteePhase(task, onTestFinished, 'voting');
    const reviewPhase = await addPhase('review');
    // The Member role may vote and may not review.
    const memberEmail = await createMemberEmail();
    const invitedMemberEmail = await createMemberEmail();
    const invitee = await createAccount();
    for (const email of [invitee.email, invitedMemberEmail]) {
      await adminCaller.decision.addPhaseInvitee({ phaseId: phase.id, email });
    }

    const { items, inviteeCount } =
      await adminCaller.decision.listPhaseInvitees({ phaseId: phase.id });

    // The copy of a list takes both of them.
    expect(inviteeCount).toBe(2);
    const pick = (source: 'invited' | 'participant') =>
      items
        .filter((item) => item.source === source)
        .map(({ email, status }) => ({ email, status }));
    // A participant on the invite list is listed once, as a participant.
    expect(pick('invited')).toEqual([
      { email: invitee.email, status: 'invited' },
    ]);
    for (const email of [memberEmail, invitedMemberEmail]) {
      expect(pick('participant')).toContainEqual({ email, status: 'joined' });
    }

    const onReview = await adminCaller.decision.listPhaseInvitees({
      phaseId: reviewPhase.id,
    });
    expect(onReview.items.map(({ email }) => email)).not.toContain(memberEmail);
  });
});
