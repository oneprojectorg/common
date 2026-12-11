import {
  fanOutToRecipients,
  getNotificationChannels,
  listTransitionProposalIds,
  phaseTransitionedVerb,
  proposalAdvancedVerb,
  recordVerbActivity,
} from '@op/common';
import { Events, inngest } from '@op/events';
import { realtime } from '@op/realtime/server';

import { deriveIdempotencyKey } from './deriveIdempotencyKey';
import { runVerbPipeline } from './runVerbPipeline';

const { phaseTransitioned, manualSelectionsConfirmed } = Events;

// Both events can describe one move, so the keys come from the transition and
// the second event finds the activities the first one recorded.
export const handlePhaseTransitioned = inngest.createFunction(
  { id: 'handlePhaseTransitioned' },
  [
    { event: phaseTransitioned.name },
    { event: manualSelectionsConfirmed.name },
  ],
  async ({ event, step }) => {
    const { transitionHistoryId } = phaseTransitioned.schema.parse(event.data);
    if (!transitionHistoryId) {
      return { message: 'Event has no transition id; skipped' };
    }

    const phase = await runVerbPipeline({
      step,
      definition: phaseTransitionedVerb,
      payload: { transitionHistoryId },
      idempotencyKey: deriveIdempotencyKey(transitionHistoryId, 'phase'),
      stepPrefix: 'phase:',
    });

    // One step for every proposal, so a large move stays under the step limit.
    const advanced = await step.run('record-proposal-advances', async () => {
      let inserted = 0;
      const notifiedAuthUserIds: Array<string> = [];
      for (const proposalId of await listTransitionProposalIds(
        transitionHistoryId,
      )) {
        const payload = { transitionHistoryId, proposalId };
        const recorded = await recordVerbActivity({
          definition: proposalAdvancedVerb,
          payload,
          idempotencyKey: deriveIdempotencyKey(transitionHistoryId, proposalId),
        });
        if (
          !recorded ||
          proposalAdvancedVerb.skip?.(recorded.context, payload)
        ) {
          continue;
        }
        const recipients = await proposalAdvancedVerb.resolveRecipients(
          recorded.context,
          payload,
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

    if (advanced.notifiedAuthUserIds.length > 0) {
      await step.run('publish-proposal-advances', () =>
        realtime.publishMany(
          getNotificationChannels({
            authUserIds: advanced.notifiedAuthUserIds,
          }),
          { mutationId: crypto.randomUUID() },
        ),
      );
    }

    const phaseInserted = phase.notified ? phase.inserted : 0;
    return {
      message: `${phaseInserted} phase move and ${advanced.inserted} proposal advance notification(s) recorded`,
    };
  },
);
