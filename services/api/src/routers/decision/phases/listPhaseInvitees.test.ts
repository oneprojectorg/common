import { assertProfileAccess, decisionPermission } from '@op/common';
import { db, eq } from '@op/db/client';
import { profileUsers } from '@op/db/schema';
import { permission } from 'access-zones';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  loadMemberGrants,
  loadPendingDecisionInvites,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';
import { createUnauthenticatedCaller } from '../../../test/helpers/phaseTestUtils';
import { createAuthenticatedCaller } from '../../../test/supabase-utils';

describe.concurrent('listPhaseInvitees', () => {
  it('drops an invitee from every phase list when they decline the decision invite', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId, createAccount } =
      await setupInviteePhase(task, onTestFinished, 'voting');
    const account = await createAccount();
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });
    const [invite] = await loadPendingDecisionInvites({
      decisionProfileId,
      email: account.email,
    });
    if (!invite) {
      throw new Error('Expected a pending decision invite');
    }

    const inviteeCaller = await createAuthenticatedCaller(account.email);
    await inviteeCaller.profile.declineInvite({ inviteId: invite.id });

    const { items } = await adminCaller.decision.listPhaseInvitees({
      phaseId: phase.id,
    });
    expect(items).toEqual([]);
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
    ).toEqual([]);
  });

  it('shows an invitee as invited until they accept the decision invite, then as joined with read-only access to the decision', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId, createAccount } =
      await setupInviteePhase(task, onTestFinished, 'voting');
    const account = await createAccount();
    const added = await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });
    const [invite] = await loadPendingDecisionInvites({
      decisionProfileId,
      email: account.email,
    });
    if (!invite) {
      throw new Error('Expected a pending decision invite');
    }

    const before = await adminCaller.decision.listPhaseInvitees({
      phaseId: phase.id,
    });
    expect(before.items).toMatchObject([
      {
        profileUserId: added.profileUserId,
        email: account.email,
        profile: { id: account.userProfileId },
        status: 'invited',
      },
    ]);
    const [{ at } = { at: '' }] = before.items;
    expect(new Date(at).toISOString()).toBe(at);

    const inviteeCaller = await createAuthenticatedCaller(account.email);
    await inviteeCaller.profile.acceptInvite({ inviteId: invite.id });

    const after = await adminCaller.decision.listPhaseInvitees({
      phaseId: phase.id,
    });
    expect(after.items).toMatchObject([
      { profileUserId: added.profileUserId, status: 'joined' },
    ]);

    // The decision invite carried no role: read-only, granted directly.
    expect(
      await loadMemberGrants({
        profileId: decisionProfileId,
        authUserId: account.authUserId,
      }),
    ).toMatchObject([
      {
        roleCount: 0,
        permissions: { profile: permission.READ, decisions: permission.READ },
      },
    ]);
    // The phase permissions were held since the invite to the phase.
    await expect(
      assertProfileAccess({
        user: { id: account.authUserId },
        profileId: phase.profileId,
        permissions: { decisions: permission.READ | decisionPermission.VOTE },
      }),
    ).resolves.toBeDefined();
  });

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

  it('refuses a member of the decision who does not administer it', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, createMemberCaller } = await setupInviteePhase(
      task,
      onTestFinished,
    );
    const memberCaller = await createMemberCaller();

    await expect(
      memberCaller.decision.listPhaseInvitees({ phaseId: phase.id }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });

  it('requires authentication', async () => {
    const caller = await createUnauthenticatedCaller();

    await expect(
      caller.decision.listPhaseInvitees({ phaseId: randomUUID() }),
    ).rejects.toMatchObject({
      cause: { name: 'AccessTierError', callerTier: 'none' },
    });
  });
});
