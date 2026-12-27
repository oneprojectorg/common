import { Events } from '@op/events';
import type { TraceCarrier } from '@op/logging';

import { CommonError } from '../../utils';

export interface OutboxRowInput {
  id: string;
  eventName: string;
  payload: unknown;
}

export const buildOutboxEvent = (
  row: OutboxRowInput,
  traceCarrier?: TraceCarrier,
) => {
  switch (row.eventName) {
    case Events.proposalCommentPosted.name:
      return {
        id: row.id,
        name: Events.proposalCommentPosted.name,
        data: {
          ...Events.proposalCommentPosted.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    case Events.commentPosted.name:
      return {
        id: row.id,
        name: Events.commentPosted.name,
        data: {
          ...Events.commentPosted.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    case Events.projectUpdatePosted.name:
      return {
        id: row.id,
        name: Events.projectUpdatePosted.name,
        data: {
          ...Events.projectUpdatePosted.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    case Events.projectStewardAsked.name:
      return {
        id: row.id,
        name: Events.projectStewardAsked.name,
        data: {
          ...Events.projectStewardAsked.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    case Events.projectStewardAccepted.name:
      return {
        id: row.id,
        name: Events.projectStewardAccepted.name,
        data: {
          ...Events.projectStewardAccepted.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    case Events.projectStewardDeclined.name:
      return {
        id: row.id,
        name: Events.projectStewardDeclined.name,
        data: {
          ...Events.projectStewardDeclined.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    case Events.projectArchived.name:
      return {
        id: row.id,
        name: Events.projectArchived.name,
        data: {
          ...Events.projectArchived.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    case Events.projectUpdateDue.name:
      return {
        id: row.id,
        name: Events.projectUpdateDue.name,
        data: {
          ...Events.projectUpdateDue.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    default:
      throw new CommonError(`Unknown outbox event: ${row.eventName}`);
  }
};

export type OutboxEvent = ReturnType<typeof buildOutboxEvent>;

export const getStoredTraceCarrier = (payload: unknown): unknown =>
  typeof payload === 'object' && payload !== null && '_trace' in payload
    ? payload._trace
    : undefined;
