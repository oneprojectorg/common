import { db } from '@op/db/client';
import { eventOutbox } from '@op/db/schema';
import {
  extractTraceContext,
  injectTraceContext,
  logger,
  markSpanFailed,
  withSpan,
} from '@op/logging';
import { and, asc, eq, inArray, isNull, lt, sql } from 'drizzle-orm';

import {
  type OutboxEvent,
  buildOutboxEvent,
  getStoredTraceCarrier,
} from './buildOutboxEvent';

export const OUTBOX_MAX_ATTEMPTS = 5;

export interface RelayOutboxEventsInput {
  send: (event: OutboxEvent) => Promise<void>;
  limit?: number;
  ids?: string[];
}

export const relayOutboxEvents = async ({
  send,
  limit = 100,
  ids,
}: RelayOutboxEventsInput) => {
  const rows = await db
    .select()
    .from(eventOutbox)
    .where(
      and(
        isNull(eventOutbox.sentAt),
        lt(eventOutbox.attempts, OUTBOX_MAX_ATTEMPTS),
        ids ? inArray(eventOutbox.id, ids) : undefined,
      ),
    )
    .orderBy(asc(eventOutbox.createdAt), asc(eventOutbox.id))
    .limit(limit);

  let sent = 0;
  let failed = 0;
  let exhausted = 0;

  for (const row of rows) {
    await withSpan(
      'outbox.relay',
      {
        parent: extractTraceContext(getStoredTraceCarrier(row.payload)),
        attributes: {
          'outbox.id': row.id,
          'outbox.event_name': row.eventName,
          'outbox.attempt': row.attempts + 1,
        },
      },
      async (span) => {
        try {
          await send(buildOutboxEvent(row, injectTraceContext()));
          await db
            .update(eventOutbox)
            .set({
              sentAt: sql`(now() AT TIME ZONE 'utc'::text)`,
              attempts: row.attempts + 1,
            })
            .where(eq(eventOutbox.id, row.id));
          sent += 1;
        } catch (error) {
          markSpanFailed(span, error);
          logger.error('Outbox relay failed to send event', {
            error,
            outboxId: row.id,
            eventName: row.eventName,
          });
          const attempts = row.attempts + 1;
          await db
            .update(eventOutbox)
            .set({ attempts })
            .where(eq(eventOutbox.id, row.id));
          failed += 1;
          if (attempts === OUTBOX_MAX_ATTEMPTS) {
            span.setAttribute('outbox.exhausted', true);
            logger.error('Outbox event gave up after max attempts', {
              error,
              outboxId: row.id,
              eventName: row.eventName,
              attempts,
              maxAttempts: OUTBOX_MAX_ATTEMPTS,
              queuedAt: row.createdAt,
            });
            exhausted += 1;
          }
        }
      },
    );
  }

  return { sent, failed, exhausted };
};
