import { reviewRevisionSubmittedVerb } from '@op/common';
import { db } from '@op/db/client';
import { proposalReviewRequests } from '@op/db/schema';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';
import { asc, inArray } from 'drizzle-orm';

import { deriveIdempotencyKey } from './deriveIdempotencyKey';
import { runVerbPipeline } from './runVerbPipeline';

const { reviewProposalRevisionSubmitted } = Events;

export const handleRevisionSubmitted = inngest.createFunction(
  { id: 'handleRevisionSubmitted' },
  { event: reviewProposalRevisionSubmitted.name },
  async ({ event, step }) => {
    const { proposalId, revisionRequestIds, sourceProfileId } =
      reviewProposalRevisionSubmitted.schema.parse(event.data);

    const eventId = event.id;
    if (!eventId) {
      logger.error(
        'review/proposal-revision-submitted event has no id; skipping',
        { proposalId },
      );
      return { message: 'Event has no id; skipped' };
    }

    const assignmentIds = await step.run('list-answered-assignments', () =>
      db
        .selectDistinct({ assignmentId: proposalReviewRequests.assignmentId })
        .from(proposalReviewRequests)
        .where(inArray(proposalReviewRequests.id, revisionRequestIds))
        .orderBy(asc(proposalReviewRequests.assignmentId))
        .then((rows) => rows.map(({ assignmentId }) => assignmentId)),
    );

    let inserted = 0;
    for (const assignmentId of assignmentIds) {
      const result = await runVerbPipeline({
        step,
        definition: reviewRevisionSubmittedVerb,
        payload: { assignmentId, proposalId, sourceProfileId },
        idempotencyKey: deriveIdempotencyKey(eventId, assignmentId),
        stepPrefix: `${assignmentId}:`,
      });
      if (result.notified) {
        inserted += result.inserted;
      }
    }

    return { message: `${inserted} resubmission notification(s) recorded` };
  },
);
