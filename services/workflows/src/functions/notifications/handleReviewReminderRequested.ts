import {
  getNotificationChannels,
  listReviewersWithOpenAssignments,
  reviewReminderVerb,
  supersedeNotifications,
} from '@op/common';
import { REVIEW_REMINDER } from '@op/common/client';
import { db } from '@op/db/client';
import { Events, inngest } from '@op/events';
import { realtime } from '@op/realtime/server';

import { getReviewReminderKey } from './reviewReminderKey';
import { runVerbPipeline } from './runVerbPipeline';

const { reviewReminderRequested } = Events;

export const handleReviewReminderRequested = inngest.createFunction(
  { id: 'handleReviewReminderRequested' },
  { event: reviewReminderRequested.name },
  async ({ event, step }) => {
    const { batchId, processInstanceId, phaseId, reviewerProfileIds } =
      reviewReminderRequested.schema.parse(event.data);

    const openReviewerIds = await step.run('list-open-reviewers', () =>
      listReviewersWithOpenAssignments({
        processInstanceId,
        phaseId,
        reviewerProfileIds,
      }).then((rows) => rows.map(({ reviewerProfileId }) => reviewerProfileId)),
    );

    let inserted = 0;
    for (const reviewerProfileId of openReviewerIds) {
      const result = await runVerbPipeline({
        step,
        definition: reviewReminderVerb,
        payload: { batchId, processInstanceId, phaseId, reviewerProfileId },
        idempotencyKey: getReviewReminderKey(batchId, reviewerProfileId),
        stepPrefix: `${reviewerProfileId}:`,
      });
      if (!result.notified) {
        continue;
      }
      inserted += result.inserted;
      const superseded = await step.run(`${reviewerProfileId}:supersede`, () =>
        supersedeNotifications({
          db,
          verb: REVIEW_REMINDER,
          objectType: 'reviewer',
          objectIds: [reviewerProfileId],
          targetIds: [processInstanceId],
        }),
      );
      // The pipeline already published, while the older row was still there.
      if (superseded.authUserIds.length > 0) {
        await step.run(`${reviewerProfileId}:publish-superseded`, () =>
          realtime.publishMany(
            getNotificationChannels({ authUserIds: superseded.authUserIds }),
            { mutationId: crypto.randomUUID() },
          ),
        );
      }
    }

    return { message: `${inserted} review reminder(s) recorded` };
  },
);
