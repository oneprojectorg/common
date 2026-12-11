import {
  fanOutToRecipients,
  getNotificationChannels,
  listProposalResults,
  proposalResultAnnouncedVerb,
  recordVerbActivity,
  resultsAnnouncedVerb,
} from '@op/common';
import { Events, inngest } from '@op/events';
import { realtime } from '@op/realtime/server';

import { deriveIdempotencyKey } from './deriveIdempotencyKey';
import { runVerbPipeline } from './runVerbPipeline';

const { decisionResultsNotified } = Events;

// Keys carry a prefix: the phase move keys its proposal advances on the same
// transition and proposal ids.
export const handleResultsNotified = inngest.createFunction(
  { id: 'handleResultsNotified' },
  { event: decisionResultsNotified.name },
  async ({ event, step }) => {
    const payload = decisionResultsNotified.schema.parse(event.data);
    const { transitionHistoryId } = payload;

    const results = await runVerbPipeline({
      step,
      definition: resultsAnnouncedVerb,
      payload: { transitionHistoryId },
      idempotencyKey: deriveIdempotencyKey(transitionHistoryId, 'results'),
      stepPrefix: 'results:',
    });

    // One step for every proposal, so a large decision stays under the step
    // limit.
    const announced = await step.run('record-proposal-results', async () => {
      let inserted = 0;
      const notifiedAuthUserIds: Array<string> = [];
      for (const proposalPayload of await listProposalResults(payload)) {
        const recorded = await recordVerbActivity({
          definition: proposalResultAnnouncedVerb,
          payload: proposalPayload,
          idempotencyKey: deriveIdempotencyKey(
            transitionHistoryId,
            `result:${proposalPayload.proposalId}`,
          ),
        });
        if (
          !recorded ||
          proposalResultAnnouncedVerb.skip?.(recorded.context, proposalPayload)
        ) {
          continue;
        }
        const recipients = await proposalResultAnnouncedVerb.resolveRecipients(
          recorded.context,
          proposalPayload,
        );
        if (recipients.length > 0) {
          const result = await fanOutToRecipients({
            activityId: recorded.activity.id,
            recipients,
          });
          inserted += result.inserted;
          if (result.inserted > 0) {
            notifiedAuthUserIds.push(
              ...recipients.map(({ authUserId }) => authUserId),
            );
          }
        }
      }
      return { inserted, notifiedAuthUserIds };
    });

    if (announced.notifiedAuthUserIds.length > 0) {
      await step.run('publish-proposal-results', () =>
        realtime.publishMany(
          getNotificationChannels({
            authUserIds: announced.notifiedAuthUserIds,
          }),
          { mutationId: crypto.randomUUID() },
        ),
      );
    }

    const resultsInserted = results.notified ? results.inserted : 0;
    return {
      message: `${resultsInserted} results and ${announced.inserted} proposal result notification(s) recorded`,
    };
  },
);
