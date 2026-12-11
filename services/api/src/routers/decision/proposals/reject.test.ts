import { RejectionReason } from '@op/common/client';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { ProposalStatus, eventOutbox } from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { createAuthenticatedCaller } from '../../../test/supabase-utils';

const listRejectedRows = (proposalId: string) =>
  db
    .select({ payload: eventOutbox.payload })
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.proposalRejected.name),
        sql`${eventOutbox.payload}->>'proposalId' = ${proposalId}`,
      ),
    )
    .then((rows) => rows.map(({ payload }) => payload));

describe.concurrent('rejectProposal', () => {
  it('writes one proposal/rejected outbox row with the reason and the note', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const [proposal, adminCaller, admin] = await Promise.all([
      testData.createProposal({
        userEmail: setup.userEmail,
        processInstanceId: setup.instance.instance.id,
        proposalData: { title: `Rejected Proposal ${task.id}` },
        status: ProposalStatus.SUBMITTED,
      }),
      createAuthenticatedCaller(setup.userEmail),
      db.query.users.findFirst({
        where: { authUserId: setup.user.id },
        columns: { profileId: true },
      }),
    ]);

    await adminCaller.decision.rejectProposal({
      proposalId: proposal.id,
      reason: RejectionReason.INELIGIBLE,
      note: 'Outside the fund area.',
    });

    expect(await listRejectedRows(proposal.id)).toEqual([
      {
        proposalId: proposal.id,
        reason: RejectionReason.INELIGIBLE,
        note: 'Outside the fund area.',
        actorAuthUserId: setup.user.id,
        sourceProfileId: admin!.profileId,
      },
    ]);
  });

  it("rejects the proposal's author, who is admin of the proposal but not the decision", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const author = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const [proposal, authorCaller] = await Promise.all([
      testData.createProposal({
        userEmail: author.email,
        processInstanceId: setup.instance.instance.id,
        proposalData: { title: 'Author Proposal' },
        status: ProposalStatus.SUBMITTED,
      }),
      createAuthenticatedCaller(author.email),
    ]);

    await expect(
      authorCaller.decision.rejectProposal({
        proposalId: proposal.id,
        reason: RejectionReason.INELIGIBLE,
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });

    const row = await db.query.proposals.findFirst({
      where: { id: proposal.id },
      columns: { status: true },
    });
    expect(row?.status).toBe(ProposalStatus.SUBMITTED);
    expect(await listRejectedRows(proposal.id)).toEqual([]);
  });
});
