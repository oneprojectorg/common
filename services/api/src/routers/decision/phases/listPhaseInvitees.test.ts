import { setAnonymousParticipation } from '@op/common/testing';
import { and, db, eq } from '@op/db/client';
import { profileUsers, users } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import {
  joinDecision,
  listAllPhasePeople,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';
import { createAuthenticatedCaller } from '../../../test/supabase-utils';

describe.concurrent('listPhaseInvitees', () => {
  it('shows a participant who is anonymous in the process by their number only', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, createMemberEmail } = await setupInviteePhase(
      task,
      onTestFinished,
      'voting',
    );
    const memberEmail = await createMemberEmail();
    const memberCaller = await createAuthenticatedCaller(memberEmail);
    await setAnonymousParticipation(phase.processInstanceId);
    const visibility = await memberCaller.decision.setProcessVisibility({
      processInstanceId: phase.processInstanceId,
      isAnonymous: true,
    });

    const items = await listAllPhasePeople(adminCaller, { phaseId: phase.id });

    expect(items).toContainEqual(
      expect.objectContaining({
        source: 'participant',
        email: '',
        name: null,
        profile: null,
        participantNumber: visibility.participantNumber,
      }),
    );
    expect(JSON.stringify(items)).not.toContain(memberEmail);
  });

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

  it('leaves a member with no email, as a phone account has none, out of the list and its counts', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, createMemberEmail } = await setupInviteePhase(
      task,
      onTestFinished,
      'voting',
    );
    const email = await createMemberEmail();
    const [account] = await db
      .update(users)
      .set({ email: null })
      .where(eq(users.email, email))
      .returning({ id: users.id });
    // The cleanup of the test finds the account by its email.
    onTestFinished(async () => {
      if (account) {
        await db.update(users).set({ email }).where(eq(users.id, account.id));
      }
    });

    const items = await listAllPhasePeople(adminCaller, { phaseId: phase.id });
    const {
      items: [counts],
    } = await adminCaller.decision.getPhaseInviteeCounts({
      phaseIds: [phase.id],
    });

    expect(account).toBeDefined();
    expect(items.map((item) => item.email)).not.toContain(email);
    expect(counts?.total).toBe(items.length);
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

    const items = await listAllPhasePeople(adminCaller, { phaseId: phase.id });
    const {
      items: [counts],
    } = await adminCaller.decision.getPhaseInviteeCounts({
      phaseIds: [phase.id],
    });

    // The copy of a list takes both of them.
    expect(counts?.inviteeCount).toBe(2);
    expect(counts?.total).toBe(items.length);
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

    const onReview = await listAllPhasePeople(adminCaller, {
      phaseId: reviewPhase.id,
    });
    expect(onReview.map(({ email }) => email)).not.toContain(memberEmail);
  });

  it('pages through the invite list and then the participants, each person once', async ({
    task,
    onTestFinished,
  }) => {
    const {
      phase,
      adminCaller,
      createAccount,
      createNewcomer,
      createMemberEmail,
    } = await setupInviteePhase(task, onTestFinished, 'voting');
    const memberEmails = [await createMemberEmail(), await createMemberEmail()];
    // Added in turn, so the order of the list is the order of the adds.
    const invitedEmails: string[] = [];
    for (const email of [
      (await createAccount()).email,
      createNewcomer().email,
      (await createAccount()).email,
    ]) {
      await adminCaller.decision.addPhaseInvitee({ phaseId: phase.id, email });
      invitedEmails.push(email.toLowerCase());
    }

    const everyone = await listAllPhasePeople(adminCaller, {
      phaseId: phase.id,
    });
    const paged = await listAllPhasePeople(adminCaller, {
      phaseId: phase.id,
      limit: 2,
    });

    expect(paged).toEqual(everyone);
    const emails = paged.map(({ email }) => email.toLowerCase());
    expect(new Set(emails).size).toBe(emails.length);
    expect(emails.slice(0, invitedEmails.length)).toEqual(invitedEmails);
    expect(
      paged.slice(invitedEmails.length).map(({ source }) => source),
    ).not.toContain('invited');
    for (const email of memberEmails) {
      expect(emails).toContain(email.toLowerCase());
    }

    const firstPage = await adminCaller.decision.listPhaseInvitees({
      phaseId: phase.id,
      limit: 2,
    });
    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.next).not.toBeNull();
    const lastPage = await adminCaller.decision.listPhaseInvitees({
      phaseId: phase.id,
      limit: everyone.length,
    });
    expect(lastPage.next).toBeNull();
  });

  it('refuses a cursor it did not give out', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupInviteePhase(
      task,
      onTestFinished,
    );

    const id = phase.id;
    const sortAt = '2000-01-01 00:00:00.000001+00';
    const forged = [
      'not base64 json',
      { section: 'x' },
      { section: 2, sortAt, id },
      // Postgres would fail to read it as a timestamp.
      { section: 0, sortAt: 'garbage', id },
      { section: 0, sortAt, id: 'no-uuid' },
    ].map((cursor) =>
      typeof cursor === 'string'
        ? cursor
        : Buffer.from(JSON.stringify(cursor)).toString('base64'),
    );

    for (const cursor of forged) {
      await expect(
        adminCaller.decision.listPhaseInvitees({ phaseId: phase.id, cursor }),
      ).rejects.toMatchObject({ cause: { message: 'Invalid cursor' } });
    }
  });

  it('pages past people added at the same instant, each once', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, createAccount } = await setupInviteePhase(
      task,
      onTestFinished,
    );
    const emails = [];
    for (let added = 0; added < 3; added += 1) {
      const { email } = await createAccount();
      await adminCaller.decision.addPhaseInvitee({ phaseId: phase.id, email });
      emails.push(email);
    }
    // Only the row id tells them apart, and the microseconds a JS Date would drop.
    await db
      .update(profileUsers)
      .set({ createdAt: '2000-01-01T00:00:00.123456Z' })
      .where(eq(profileUsers.profileId, phase.profileId));

    const paged = await listAllPhasePeople(adminCaller, {
      phaseId: phase.id,
      limit: 1,
    });

    expect(
      paged
        .filter(({ source }) => source === 'invited')
        .map(({ email }) => email)
        .sort(),
    ).toEqual([...emails].sort());
  });

  it('lists a person with two membership rows on the decision once', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, decisionProfileId, adminCaller, createMemberEmail } =
      await setupInviteePhase(task, onTestFinished, 'voting');
    const email = await createMemberEmail();
    const membership = await db.query.profileUsers.findFirst({
      where: { profileId: decisionProfileId, email },
    });
    if (!membership) {
      throw new Error('The member has no membership row');
    }
    const [second] = await db
      .insert(profileUsers)
      .values({
        authUserId: membership.authUserId,
        profileId: decisionProfileId,
        email,
        name: membership.name,
      })
      .returning({ id: profileUsers.id });
    onTestFinished(async () => {
      if (second) {
        await db.delete(profileUsers).where(eq(profileUsers.id, second.id));
      }
    });
    const {
      items: [before],
    } = await adminCaller.decision.getPhaseInviteeCounts({
      phaseIds: [phase.id],
    });

    const paged = await listAllPhasePeople(adminCaller, {
      phaseId: phase.id,
      limit: 1,
    });

    expect(paged.filter((person) => person.email === email)).toHaveLength(1);
    expect(before?.total).toBe(paged.length);
  });

  it('lists and counts by status', async ({ task, onTestFinished }) => {
    const {
      phase,
      decisionProfileId,
      adminCaller,
      addPhase,
      createAccount,
      createNewcomer,
    } = await setupInviteePhase(task, onTestFinished, 'voting');
    const emptyPhase = await addPhase('review');
    const joined = await createAccount();
    const waiting = [(await createAccount()).email, createNewcomer().email];
    for (const email of [joined.email, ...waiting]) {
      await adminCaller.decision.addPhaseInvitee({ phaseId: phase.id, email });
    }
    await joinDecision({ decisionProfileId, email: joined.email });

    const everyone = await listAllPhasePeople(adminCaller, {
      phaseId: phase.id,
    });
    const invited = await listAllPhasePeople(adminCaller, {
      phaseId: phase.id,
      status: 'invited',
      limit: 1,
    });
    const joinedPeople = await listAllPhasePeople(adminCaller, {
      phaseId: phase.id,
      status: 'joined',
      limit: 1,
    });

    expect(invited.map(({ email }) => email.toLowerCase())).toEqual(
      waiting.map((email) => email.toLowerCase()),
    );
    expect(joinedPeople).toEqual(
      everyone.filter(({ status }) => status === 'joined'),
    );
    expect(joinedPeople.map(({ email }) => email)).toContain(joined.email);

    const emptyEveryone = await listAllPhasePeople(adminCaller, {
      phaseId: emptyPhase.id,
    });
    const { items } = await adminCaller.decision.getPhaseInviteeCounts({
      phaseIds: [emptyPhase.id, phase.id],
    });
    // One per id asked for, in that order.
    expect(items).toEqual([
      {
        phaseId: emptyPhase.id,
        total: emptyEveryone.length,
        added: 0,
        invited: 0,
        joined: emptyEveryone.length,
        inviteeCount: 0,
      },
      {
        phaseId: phase.id,
        total: everyone.length,
        added: 0,
        invited: 2,
        joined: everyone.length - 2,
        inviteeCount: 3,
      },
    ]);

    await expect(
      adminCaller.decision.getPhaseInviteeCounts({
        phaseIds: [phase.id, phase.id],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      adminCaller.decision.getPhaseInviteeCounts({
        phaseIds: [phase.id, crypto.randomUUID()],
      }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });
  });

  it('refuses the counts to a person who does not administer the decision of every phase', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, createMemberCaller } = await setupInviteePhase(
      task,
      onTestFinished,
    );
    const other = await setupInviteePhase(task, onTestFinished);
    const memberCaller = await createMemberCaller();

    await expect(
      memberCaller.decision.getPhaseInviteeCounts({ phaseIds: [phase.id] }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
    await expect(
      adminCaller.decision.getPhaseInviteeCounts({
        phaseIds: [phase.id, other.phase.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });
});
