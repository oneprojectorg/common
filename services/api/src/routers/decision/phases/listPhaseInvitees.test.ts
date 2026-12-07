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

  it('lists, after the invitees, the participants who may take part through what they hold on the decision', async ({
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

    const { items } = await adminCaller.decision.listPhaseInvitees({
      phaseId: phase.id,
    });

    const pick = (source: 'invited' | 'participant') =>
      items
        .filter((item) => item.source === source)
        .map(({ email, status }) => ({ email, status }));
    expect(pick('invited')).toEqual([
      { email: invitee.email, status: 'invited' },
      { email: invitedMemberEmail, status: 'joined' },
    ]);
    // A participant on the invite list is listed once, as an invitee.
    expect(pick('participant')).toContainEqual({
      email: memberEmail,
      status: 'joined',
    });
    expect(pick('participant')).not.toContainEqual(
      expect.objectContaining({ email: invitedMemberEmail }),
    );

    const onReview = await adminCaller.decision.listPhaseInvitees({
      phaseId: reviewPhase.id,
    });
    expect(onReview.items.map(({ email }) => email)).not.toContain(memberEmail);
  });
});
