import { InngestTestEngine } from '@inngest/test';
import { db } from '@op/db/client';
import {
  ProposalStatus,
  activities,
  notifications,
  proposals,
} from '@op/db/schema';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { seedProposalSubmission } from '../../../testing/proposalSubmission';
import { handleProposalSubmitted } from './handleProposalSubmitted';

const run = (
  event: Awaited<ReturnType<typeof seedProposalSubmission>>['event'],
) =>
  new InngestTestEngine({ function: handleProposalSubmitted }).execute({
    events: [event],
  });

const categoriesFor = (authUserId: string, idempotencyKey: string) =>
  db
    .select({ category: notifications.category })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(
      and(
        eq(notifications.authUserId, authUserId),
        eq(activities.idempotencyKey, idempotencyKey),
      ),
    )
    .then((rows) => rows.map(({ category }) => category));

describe.concurrent('handleProposalSubmitted', () => {
  it('tells the submitter and the decision admins', async ({
    task,
    onTestFinished,
  }) => {
    const { event, author, admin } = await seedProposalSubmission(
      task,
      onTestFinished,
    );

    const { result } = await run(event);

    expect(result).toEqual({
      message: '2 submission notification(s) recorded',
    });
    expect(await categoriesFor(author.authUserId, event.id)).toEqual([
      'proposalsAndComments',
    ]);
    expect(await categoriesFor(admin.id, event.id)).toEqual(['processUpdates']);
  });

  it('gives an admin who collaborates one row, as a collaborator', async ({
    task,
    onTestFinished,
  }) => {
    const { event, admin } = await seedProposalSubmission(
      task,
      onTestFinished,
      { adminCollaborates: true },
    );

    await run(event);

    expect(await categoriesFor(admin.id, event.id)).toEqual([
      'proposalsAndComments',
    ]);
  });

  it('writes each notification once when the event runs twice', async ({
    task,
    onTestFinished,
  }) => {
    const { event, author } = await seedProposalSubmission(
      task,
      onTestFinished,
    );

    await run(event);
    const { result } = await run(event);

    expect(result).toEqual({
      message: '0 submission notification(s) recorded',
    });
    expect(await categoriesFor(author.authUserId, event.id)).toHaveLength(1);
  });

  it('records nothing for a proposal back in draft', async ({
    task,
    onTestFinished,
  }) => {
    const { event, proposalId, author } = await seedProposalSubmission(
      task,
      onTestFinished,
    );
    // Stands in for unsubmitDevelopedProposal, which needs a developed proposal.
    await db
      .update(proposals)
      .set({ status: ProposalStatus.DRAFT })
      .where(eq(proposals.id, proposalId));

    const { result } = await run(event);

    expect(result).toEqual({
      message: 'Proposal is back in draft; no notification',
    });
    expect(await categoriesFor(author.authUserId, event.id)).toEqual([]);
  });
});
