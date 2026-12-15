import {
  type NotificationVerb,
  fanOutToRecipients,
  getNotificationChannels,
  recordVerbActivity,
} from '@op/common';
import { db } from '@op/db/client';
import type { Activity } from '@op/db/schema';
import type { inngest } from '@op/events';
import { realtime } from '@op/realtime/server';
import type { GetStepTools } from 'inngest';

export type VerbPipelineResult =
  | { notified: true; inserted: number; activityId: string }
  | { notified: false; message: string };

// The step ids and their order are part of each function's history: Inngest
// matches memoized step results by id, so a rename breaks runs in flight.
export const runVerbPipeline = async <TPayload, TContext>({
  step,
  definition,
  payload,
  idempotencyKey,
  stepPrefix = '',
}: {
  step: GetStepTools<typeof inngest>;
  definition: NotificationVerb<TPayload, TContext>;
  payload: TPayload;
  idempotencyKey: string;
  stepPrefix?: string;
}): Promise<VerbPipelineResult> => {
  const recorded = await step.run(
    `${stepPrefix}record-activity`,
    async (): Promise<{ activity: Activity; context: unknown } | null> =>
      recordVerbActivity({ definition, payload, idempotencyKey }),
  );

  if (!recorded) {
    return { notified: false, message: definition.messages.gone };
  }

  const { activity } = recorded;
  const context = definition.contextSchema.parse(recorded.context);

  const skipReason = definition.skip?.(context, payload) ?? null;
  if (skipReason) {
    return { notified: false, message: skipReason };
  }

  const { isSuppressed } = definition;
  if (isSuppressed) {
    const suppressed = await step.run(
      `${stepPrefix}check-moderation`,
      async () => isSuppressed(payload),
    );
    if (suppressed) {
      return { notified: false, message: definition.messages.suppressed };
    }
  }

  // Not 'get-recipients': runs from before the pipeline memoized that id with
  // a result that has no category, so a new id makes a resumed run resolve
  // the recipients again.
  const recipients = await step.run(
    `${stepPrefix}resolve-recipients`,
    async () => definition.resolveRecipients(context, payload),
  );

  if (recipients.length === 0) {
    return { notified: false, message: definition.messages.noRecipients };
  }

  const { getClosedReason } = definition;
  const fanOut = await step.run(
    `${stepPrefix}fan-out`,
    async (): Promise<{ inserted: number; closedReason: string | null }> => {
      if (!getClosedReason) {
        const { inserted } = await fanOutToRecipients({
          activityId: activity.id,
          recipients,
        });
        return { inserted, closedReason: null };
      }
      return db.transaction(async (tx) => {
        const closedReason = await getClosedReason({ payload, db: tx });
        if (closedReason) {
          return { inserted: 0, closedReason };
        }
        const { inserted } = await fanOutToRecipients({
          activityId: activity.id,
          recipients,
          db: tx,
        });
        return { inserted, closedReason: null };
      });
    },
  );

  if (fanOut.closedReason) {
    return { notified: false, message: fanOut.closedReason };
  }

  if (fanOut.inserted > 0) {
    await step.run(`${stepPrefix}publish-notifications`, () =>
      realtime.publishMany(
        getNotificationChannels({
          authUserIds: recipients.map(({ authUserId }) => authUserId),
        }),
        { mutationId: crypto.randomUUID() },
      ),
    );
  }

  return { notified: true, inserted: fanOut.inserted, activityId: activity.id };
};
