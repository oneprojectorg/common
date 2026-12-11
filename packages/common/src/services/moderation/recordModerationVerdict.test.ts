import { db } from '@op/db/client';
import {
  eventOutbox,
  moderationFlags,
  moderationSubmissions,
} from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import * as outbox from '../notifications/writeOutboxEvent';
import * as flagStore from './moderationFlagStore';
import {
  createAutomatedFlag,
  createPendingFlag,
  findOpenModerationFlag,
} from './moderationFlagStore';
import {
  TEXT_TASK_ID,
  recordSubmissionRound,
} from './moderationSubmissionStore';
import { recordModerationVerdict } from './recordModerationVerdict';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

const seedRound = async (onTestFinished: OnTestFinished) => {
  const itemId = randomUUID();
  const roundId = randomUUID();
  onTestFinished(async () => {
    await db
      .delete(eventOutbox)
      .where(sql`${eventOutbox.payload}->>'itemId' = ${itemId}`);
    await db.delete(moderationFlags).where(eq(moderationFlags.itemId, itemId));
    await db
      .delete(moderationSubmissions)
      .where(eq(moderationSubmissions.itemId, itemId));
  });
  await recordSubmissionRound('post', itemId, roundId, [TEXT_TASK_ID]);
  return {
    itemId,
    verdict: {
      itemType: 'post' as const,
      itemId,
      roundId,
      verdict: 'flagged' as const,
      reason: 'hate',
    },
  };
};

const flaggedPayloads = (itemId: string) =>
  db
    .select({ payload: eventOutbox.payload })
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, Events.contentFlagged.name),
        sql`${eventOutbox.payload}->>'itemId' = ${itemId}`,
      ),
    )
    .then((rows) => rows.map(({ payload }) => payload));

describe('recordModerationVerdict outbox write', () => {
  it('writes the flag and its content/flagged row together', async ({
    onTestFinished,
  }) => {
    const { itemId, verdict } = await seedRound(onTestFinished);

    const result = await recordModerationVerdict(verdict);

    expect(result.action).toBe('created');
    expect(await flaggedPayloads(itemId)).toEqual([
      { itemType: 'post', itemId, moderationFlagId: result.flag?.id },
    ]);
  });

  it('writes no second row when the webhook is delivered again', async ({
    onTestFinished,
  }) => {
    const { itemId, verdict } = await seedRound(onTestFinished);

    await recordModerationVerdict(verdict);
    const again = await recordModerationVerdict(verdict);

    expect(again.action).toBe('noop');
    expect(await flaggedPayloads(itemId)).toHaveLength(1);
  });

  it('writes a row when a pending report is confirmed', async ({
    onTestFinished,
  }) => {
    const { itemId, verdict } = await seedRound(onTestFinished);
    const { flag: pending } = await createPendingFlag({
      itemType: 'post',
      itemId,
      flaggedByProfileId: null,
    });

    const result = await recordModerationVerdict(verdict);

    expect(result.action).toBe('flagged');
    expect(await flaggedPayloads(itemId)).toEqual([
      { itemType: 'post', itemId, moderationFlagId: pending.id },
    ]);
  });

  it('writes no row when a concurrent webhook created the flag first', async ({
    onTestFinished,
  }) => {
    const { itemId, verdict } = await seedRound(onTestFinished);
    await createAutomatedFlag({ itemType: 'post', itemId });
    // The other webhook's insert lands between this one's read and its write.
    const lookup = vi
      .spyOn(flagStore, 'findOpenModerationFlag')
      .mockResolvedValueOnce(undefined);
    onTestFinished(() => lookup.mockRestore());

    const result = await recordModerationVerdict(verdict);

    expect(result.action).toBe('noop');
    expect(await flaggedPayloads(itemId)).toEqual([]);
  });

  it('keeps no flag when its outbox row fails to write', async ({
    onTestFinished,
  }) => {
    const { itemId, verdict } = await seedRound(onTestFinished);
    const write = vi
      .spyOn(outbox, 'writeOutboxEvent')
      .mockRejectedValueOnce(new Error('outbox down'));
    onTestFinished(() => write.mockRestore());

    await expect(recordModerationVerdict(verdict)).rejects.toThrow(
      'outbox down',
    );

    expect(await findOpenModerationFlag('post', itemId)).toBeUndefined();
    expect(await flaggedPayloads(itemId)).toEqual([]);
  });
});
