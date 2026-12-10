import { db } from '@op/db/client';
import { eventOutbox } from '@op/db/schema';
import { Events } from '@op/events';
import { registerTestTracing } from '@op/logging/testing';
import { trace } from '@opentelemetry/api';
import { eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  onTestFinished,
} from 'vitest';

import type { OutboxEvent } from './buildOutboxEvent';
import { OUTBOX_MAX_ATTEMPTS, relayOutboxEvents } from './relayOutboxEvents';
import { writeOutboxEvent } from './writeOutboxEvent';

const seedRow = async () => {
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
  return row;
};

const readRow = async (id: string) => {
  const rows = await db
    .select()
    .from(eventOutbox)
    .where(inArray(eventOutbox.id, [id]));
  return rows[0]!;
};

describe('relayOutboxEvents', () => {
  it('sends an unsent row once, with the row id as the event id', async () => {
    const row = await seedRow();
    const sends: OutboxEvent[] = [];

    const first = await relayOutboxEvents({
      ids: [row.id],
      send: async (event) => {
        sends.push(event);
      },
    });
    const second = await relayOutboxEvents({
      ids: [row.id],
      send: async (event) => {
        sends.push(event);
      },
    });

    expect(first.sent).toBe(1);
    expect(second.sent).toBe(0);
    expect(sends).toHaveLength(1);
    expect(sends[0]!.id).toBe(row.id);
    expect(sends[0]!.name).toBe(Events.proposalCommentPosted.name);
    expect(sends[0]!.data).toEqual(row.payload);

    const after = await readRow(row.id);
    expect(after.sentAt).not.toBeNull();
    expect(after.attempts).toBe(1);
  });

  it('keeps a failed row unsent and bumps attempts', async () => {
    const row = await seedRow();

    const result = await relayOutboxEvents({
      ids: [row.id],
      send: async () => {
        throw new Error('inngest is down');
      },
    });

    expect(result.failed).toBe(1);
    expect(result.sent).toBe(0);
    const after = await readRow(row.id);
    expect(after.sentAt).toBeNull();
    expect(after.attempts).toBe(1);
  });

  it('counts a row as exhausted once, when its last attempt fails', async () => {
    const row = await seedRow();
    await db
      .update(eventOutbox)
      .set({ attempts: OUTBOX_MAX_ATTEMPTS - 1 })
      .where(eq(eventOutbox.id, row.id));
    const failingSend = async () => {
      throw new Error('inngest is down');
    };

    const first = await relayOutboxEvents({ ids: [row.id], send: failingSend });
    const second = await relayOutboxEvents({
      ids: [row.id],
      send: failingSend,
    });

    expect(first).toEqual({ sent: 0, failed: 1, exhausted: 1 });
    expect(second).toEqual({ sent: 0, failed: 0, exhausted: 0 });
    const after = await readRow(row.id);
    expect(after.sentAt).toBeNull();
    expect(after.attempts).toBe(OUTBOX_MAX_ATTEMPTS);
  });

  it('skips a row that has used up its attempts', async () => {
    const row = await seedRow();
    await db
      .update(eventOutbox)
      .set({ attempts: OUTBOX_MAX_ATTEMPTS })
      .where(eq(eventOutbox.id, row.id));
    const sends: OutboxEvent[] = [];

    const result = await relayOutboxEvents({
      ids: [row.id],
      send: async (event) => {
        sends.push(event);
      },
    });

    expect(result).toEqual({ sent: 0, failed: 0, exhausted: 0 });
    expect(sends).toHaveLength(0);
    const after = await readRow(row.id);
    expect(after.sentAt).toBeNull();
    expect(after.attempts).toBe(OUTBOX_MAX_ATTEMPTS);
  });

  describe('with tracing', () => {
    let tracing: ReturnType<typeof registerTestTracing>;

    beforeAll(() => {
      tracing = registerTestTracing();
    });

    afterAll(() => {
      tracing.unregister();
    });

    it('continues the writer trace through the relay into the sent event', async () => {
      const { requestTraceId, row } = await trace
        .getTracer('test')
        .startActiveSpan('request', async (span) => {
          const seeded = await seedRow();
          span.end();
          return { requestTraceId: span.spanContext().traceId, row: seeded };
        });
      const sends: OutboxEvent[] = [];

      await relayOutboxEvents({
        ids: [row.id],
        send: async (event) => {
          sends.push(event);
        },
      });

      const spans = tracing.exporter.getFinishedSpans();
      const relaySpan = spans.find((span) => span.name === 'outbox.relay');
      expect(relaySpan?.spanContext().traceId).toBe(requestTraceId);
      expect(relaySpan?.attributes['outbox.id']).toBe(row.id);
      expect(sends[0]!.data._trace?.traceparent).toContain(requestTraceId);
      expect(sends[0]!.data._trace?.traceparent).toContain(
        relaySpan!.spanContext().spanId,
      );
    });
  });
});
