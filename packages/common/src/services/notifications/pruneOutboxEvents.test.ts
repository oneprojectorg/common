import { db } from '@op/db/client';
import { eventOutbox } from '@op/db/schema';
import { Events } from '@op/events';
import { eq, inArray, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, onTestFinished } from 'vitest';

import { pruneOutboxEvents } from './pruneOutboxEvents';
import { writeOutboxEvent } from './writeOutboxEvent';

const seedRow = async ({ sentDaysAgo }: { sentDaysAgo: number | null }) => {
  const row = await writeOutboxEvent({
    eventName: Events.proposalCommentPosted.name,
    payload: {
      postId: randomUUID(),
      proposalId: randomUUID(),
      authorProfileId: randomUUID(),
    },
  });
  onTestFinished(async () => {
    await db.delete(eventOutbox).where(inArray(eventOutbox.id, [row.id]));
  });
  if (sentDaysAgo !== null) {
    await db
      .update(eventOutbox)
      .set({
        sentAt: sql`(now() AT TIME ZONE 'utc'::text) - make_interval(days => ${sentDaysAgo})`,
      })
      .where(eq(eventOutbox.id, row.id));
  }
  return row;
};

const remainingIds = async (ids: string[]) => {
  const rows = await db
    .select({ id: eventOutbox.id })
    .from(eventOutbox)
    .where(inArray(eventOutbox.id, ids));
  return rows.map((row) => row.id);
};

describe('pruneOutboxEvents', () => {
  it('deletes rows sent more than 30 days ago and keeps the rest', async () => {
    const oldSent = await seedRow({ sentDaysAgo: 31 });
    const recentSent = await seedRow({ sentDaysAgo: 29 });
    const unsent = await seedRow({ sentDaysAgo: null });
    await db
      .update(eventOutbox)
      .set({
        createdAt: sql`(now() AT TIME ZONE 'utc'::text) - make_interval(days => 60)`,
      })
      .where(eq(eventOutbox.id, unsent.id));

    const result = await pruneOutboxEvents();

    expect(result.deleted).toBeGreaterThanOrEqual(1);
    expect(
      await remainingIds([oldSent.id, recentSent.id, unsent.id]),
    ).toEqual(expect.arrayContaining([recentSent.id, unsent.id]));
    expect(await remainingIds([oldSent.id])).toEqual([]);
  });
});
