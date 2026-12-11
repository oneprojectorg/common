import { InngestTestEngine } from '@inngest/test';
import { db } from '@op/db/client';
import { activities, notifications } from '@op/db/schema';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { seedProposalRejection } from '../../../testing/proposalRejection';
import { handleProposalRejected } from './handleProposalRejected';

const run = (
  event: Awaited<ReturnType<typeof seedProposalRejection>>['event'],
) =>
  new InngestTestEngine({ function: handleProposalRejected }).execute({
    events: [event],
  });

const rowsFor = (authUserId: string, idempotencyKey: string) =>
  db
    .select({ id: notifications.id })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(
      and(
        eq(notifications.authUserId, authUserId),
        eq(activities.idempotencyKey, idempotencyKey),
      ),
    );

describe.concurrent('handleProposalRejected', () => {
  it('tells every author but not the admin who rejected it', async ({
    task,
    onTestFinished,
  }) => {
    const { event, authors, admin, adminEmail, testData, proposal } =
      await seedProposalRejection(task, onTestFinished);
    await testData.grantProfileAccess(
      proposal.profileId,
      admin.id,
      adminEmail,
      false,
    );

    const { result } = await run(event);

    expect(result).toEqual({
      message: '2 rejection notification(s) recorded',
    });
    for (const author of authors) {
      expect(await rowsFor(author.authUserId, event.id)).toHaveLength(1);
    }
    expect(await rowsFor(admin.id, event.id)).toEqual([]);
  });

  it('writes each notification once when the event runs twice', async ({
    task,
    onTestFinished,
  }) => {
    const { event, authors } = await seedProposalRejection(
      task,
      onTestFinished,
    );

    await run(event);
    const { result } = await run(event);

    expect(result).toEqual({
      message: '0 rejection notification(s) recorded',
    });
    for (const author of authors) {
      expect(await rowsFor(author.authUserId, event.id)).toHaveLength(1);
    }
  });

  it('records nothing for a rejection that was undone', async ({
    task,
    onTestFinished,
  }) => {
    const { event, authors, undo } = await seedProposalRejection(
      task,
      onTestFinished,
    );
    await undo();

    const { result } = await run(event);

    expect(result).toEqual({
      message: 'Proposal is no longer rejected; no notification',
    });
    expect(await rowsFor(authors[0]!.authUserId, event.id)).toEqual([]);
  });
});
