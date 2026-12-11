import { proposalMergedVerb } from '@op/common';
import { mergeAudiences } from '@op/common/client';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

import { deriveIdempotencyKey } from './deriveIdempotencyKey';
import { runVerbPipeline } from './runVerbPipeline';

const { proposalMerged } = Events;

export const handleProposalMerged = inngest.createFunction(
  { id: 'handleProposalMerged' },
  { event: proposalMerged.name },
  async ({ event, step }) => {
    const data = proposalMerged.schema.parse(event.data);

    const eventId = event.id;
    if (!eventId) {
      logger.error('proposal/merged event has no id; skipping', {
        relationshipId: data.relationshipId,
      });
      return { message: 'Event has no id; skipped' };
    }

    let inserted = 0;
    for (const audience of mergeAudiences) {
      const result = await runVerbPipeline({
        step,
        definition: proposalMergedVerb,
        payload: { ...data, audience },
        idempotencyKey: deriveIdempotencyKey(eventId, audience),
        stepPrefix: `${audience}:`,
      });
      if (result.notified) {
        inserted += result.inserted;
      }
    }

    return { message: `${inserted} merge notification(s) recorded` };
  },
);
