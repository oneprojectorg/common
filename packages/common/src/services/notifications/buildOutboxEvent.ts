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
    case Events.postReactionAdded.name:
      return {
        id: row.id,
        name: Events.postReactionAdded.name,
        data: {
          ...Events.postReactionAdded.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    case Events.reviewRevisionRequested.name:
      return {
        id: row.id,
        name: Events.reviewRevisionRequested.name,
        data: {
          ...Events.reviewRevisionRequested.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    case Events.reviewProposalRevisionSubmitted.name:
      return {
        id: row.id,
        name: Events.reviewProposalRevisionSubmitted.name,
        data: {
          ...Events.reviewProposalRevisionSubmitted.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    case Events.proposalSubmitted.name:
      return {
        id: row.id,
        name: Events.proposalSubmitted.name,
        data: {
          ...Events.proposalSubmitted.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    case Events.proposalRejected.name:
      return {
        id: row.id,
        name: Events.proposalRejected.name,
        data: {
          ...Events.proposalRejected.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    case Events.proposalMerged.name:
      return {
        id: row.id,
        name: Events.proposalMerged.name,
        data: {
          ...Events.proposalMerged.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    case Events.decisionUpdatePosted.name:
      return {
        id: row.id,
        name: Events.decisionUpdatePosted.name,
        data: {
          ...Events.decisionUpdatePosted.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    case Events.phaseTransitioned.name:
      return {
        id: row.id,
        name: Events.phaseTransitioned.name,
        data: {
          ...Events.phaseTransitioned.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    case Events.manualSelectionsConfirmed.name:
      return {
        id: row.id,
        name: Events.manualSelectionsConfirmed.name,
        data: {
          ...Events.manualSelectionsConfirmed.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    case Events.decisionResultsNotified.name:
      return {
        id: row.id,
        name: Events.decisionResultsNotified.name,
        data: {
          ...Events.decisionResultsNotified.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    case Events.contentFlagged.name:
      return {
        id: row.id,
        name: Events.contentFlagged.name,
        data: {
          ...Events.contentFlagged.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    case Events.profileInviteSent.name:
      return {
        id: row.id,
        name: Events.profileInviteSent.name,
        data: {
          ...Events.profileInviteSent.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    case Events.proposalFollowed.name:
      return {
        id: row.id,
        name: Events.proposalFollowed.name,
        data: {
          ...Events.proposalFollowed.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    case Events.decisionJoined.name:
      return {
        id: row.id,
        name: Events.decisionJoined.name,
        data: {
          ...Events.decisionJoined.schema.parse(row.payload),
          ...(traceCarrier && { _trace: traceCarrier }),
        },
      };
    case Events.profileFollowed.name:
      return {
        id: row.id,
        name: Events.profileFollowed.name,
        data: {
          ...Events.profileFollowed.schema.parse(row.payload),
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
