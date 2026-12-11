import { Channels } from '@op/common';
import { ProcessStatus } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { invitesSentPayloads } from '../../../test/helpers/invitesSentPayloads';
import {
  listAllPhasePeople,
  loadPendingDecisionInvites,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';
import { createChannelRecordingCaller } from '../../../test/supabase-utils';

type InviteeSetup = Awaited<ReturnType<typeof setupInviteePhase>>;

const publish = ({ phase, adminCaller }: InviteeSetup) =>
  adminCaller.decision.updateDecisionInstance({
    instanceId: phase.processInstanceId,
    status: ProcessStatus.PUBLISHED,
  });

describe.concurrent('sendPhaseInvites', () => {
  it('adds a person to a live decision with no invite to it, and lists them as added', async ({
    task,
    onTestFinished,
  }) => {
    const setup = await setupInviteePhase(task, onTestFinished);
    const { phase, adminCaller, decisionProfileId, addPhase, listInvited } =
      setup;
    const source = await addPhase();
    const account = await setup.createAccount();
    const copied = setup.createNewcomer();
    await publish(setup);
    await adminCaller.decision.addPhaseInvitee({
      phaseId: source.id,
      email: copied.email,
    });

    const added = await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });
    await adminCaller.decision.copyPhaseInvitees({
      phaseId: phase.id,
      sourcePhaseId: source.id,
    });

    expect(added.status).toBe('added');
    expect(
      (await listInvited(phase.id)).map(({ email, status }) => ({
        email,
        status,
      })),
    ).toEqual([
      { email: account.email, status: 'added' },
      { email: copied.email.toLowerCase(), status: 'added' },
    ]);
    for (const { email } of [account, copied]) {
      expect(
        await loadPendingDecisionInvites({ decisionProfileId, email }),
      ).toEqual([]);
    }
    expect(await invitesSentPayloads(decisionProfileId)).toEqual([]);
    const {
      items: [counts],
    } = await adminCaller.decision.getPhaseInviteeCounts({
      phaseIds: [phase.id],
    });
    expect(counts).toMatchObject({ added: 2, invited: 0, inviteeCount: 2 });
  });

  it('invites the added people to the decision once, with or without an account', async ({
    task,
    onTestFinished,
  }) => {
    const setup = await setupInviteePhase(task, onTestFinished);
    const { phase, adminEmail, adminCaller, decisionProfileId, listInvited } =
      setup;
    const account = await setup.createAccount();
    const newcomer = setup.createNewcomer();
    const memberEmail = await setup.createMemberEmail();
    await publish(setup);
    for (const email of [account.email, newcomer.email, memberEmail]) {
      await adminCaller.decision.addPhaseInvitee({ phaseId: phase.id, email });
    }
    const { caller, mutationChannels } =
      await createChannelRecordingCaller(adminEmail);

    const sent = await caller.decision.sendPhaseInvites({ phaseId: phase.id });

    expect(sent).toEqual({ invitedCount: 2 });
    expect(mutationChannels).toEqual([
      Channels.profileMembers(phase.profileId),
      Channels.profileMembers(decisionProfileId),
      Channels.decisionInstance(phase.processInstanceId),
    ]);
    for (const { email } of [account, newcomer]) {
      expect(
        await loadPendingDecisionInvites({ decisionProfileId, email }),
      ).toMatchObject([{ accessRoleId: null }]);
    }
    // A member of the decision has nothing to accept.
    expect(
      await loadPendingDecisionInvites({
        decisionProfileId,
        email: memberEmail,
      }),
    ).toEqual([]);
    expect(
      (await listInvited(phase.id)).map(({ status }) => status).sort(),
    ).toEqual(['invited', 'invited']);

    const again = await createChannelRecordingCaller(adminEmail);
    expect(
      await again.caller.decision.sendPhaseInvites({ phaseId: phase.id }),
    ).toEqual({ invitedCount: 0 });
    expect(again.mutationChannels).toEqual([]);
    expect(
      await loadPendingDecisionInvites({
        decisionProfileId,
        email: account.email,
      }),
    ).toHaveLength(1);
    expect(await invitesSentPayloads(decisionProfileId)).toEqual([
      expect.objectContaining({
        invitations: expect.arrayContaining([
          expect.objectContaining({ email: account.email.toLowerCase() }),
          expect.objectContaining({ email: newcomer.email.toLowerCase() }),
        ]),
      }),
    ]);
  });

  it('pages through the added people alone, and leaves the participants out', async ({
    task,
    onTestFinished,
  }) => {
    const setup = await setupInviteePhase(task, onTestFinished, 'voting');
    const { phase, adminCaller } = setup;
    await setup.createMemberEmail();
    const invited = await setup.createAccount();
    await publish(setup);
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: invited.email,
    });
    await adminCaller.decision.sendPhaseInvites({ phaseId: phase.id });
    const addedEmails: string[] = [];
    for (const email of [
      (await setup.createAccount()).email,
      setup.createNewcomer().email,
      (await setup.createAccount()).email,
    ]) {
      await adminCaller.decision.addPhaseInvitee({ phaseId: phase.id, email });
      addedEmails.push(email.toLowerCase());
    }

    const added = await listAllPhasePeople(adminCaller, {
      phaseId: phase.id,
      status: 'added',
      limit: 2,
    });

    expect(added.map(({ email }) => email.toLowerCase())).toEqual(addedEmails);
    expect(
      (
        await listAllPhasePeople(adminCaller, {
          phaseId: phase.id,
          status: 'invited',
        })
      ).map(({ email }) => email),
    ).toEqual([invited.email]);
  });

  it('refuses a person who does not administer the decision', async ({
    task,
    onTestFinished,
  }) => {
    const setup = await setupInviteePhase(task, onTestFinished);
    const { phase, adminCaller, decisionProfileId } = setup;
    const account = await setup.createAccount();
    await publish(setup);
    await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: account.email,
    });
    const memberCaller = await setup.createMemberCaller();

    await expect(
      memberCaller.decision.sendPhaseInvites({ phaseId: phase.id }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
    expect(
      await loadPendingDecisionInvites({
        decisionProfileId,
        email: account.email,
      }),
    ).toEqual([]);
  });
});
