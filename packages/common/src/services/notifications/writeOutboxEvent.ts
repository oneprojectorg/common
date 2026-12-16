import { type DbClient, db as defaultDb } from '@op/db/client';
import { eventOutbox } from '@op/db/schema';
import { Events } from '@op/events';
import { injectTraceContext, withSpan } from '@op/logging';
import type { z } from 'zod';

import { CommonError } from '../../utils';

type EventDefs = typeof Events;

export type OutboxPayloadByName = {
  [K in keyof EventDefs as EventDefs[K]['name']]: z.infer<
    EventDefs[K]['schema']
  >;
};

export interface WriteOutboxEventInput<N extends keyof OutboxPayloadByName> {
  eventName: N;
  payload: OutboxPayloadByName[N];
  db?: DbClient;
}

export const writeOutboxEvent = async <N extends keyof OutboxPayloadByName>({
  eventName,
  payload,
  db = defaultDb,
}: WriteOutboxEventInput<N>) =>
  withSpan(
    'outbox.write',
    { attributes: { 'outbox.event_name': eventName } },
    async (span) => {
      const traceCarrier = injectTraceContext();
      const [row] = await db
        .insert(eventOutbox)
        .values({
          eventName,
          payload: traceCarrier
            ? { ...payload, _trace: traceCarrier }
            : payload,
        })
        .returning();

      if (!row) {
        throw new CommonError('Failed to write outbox event');
      }

      span.setAttribute('outbox.id', row.id);
      return row;
    },
  );
