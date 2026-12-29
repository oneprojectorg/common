import { flushAnalytics } from '@op/analytics';
import {
  completeEndedDecisions,
  processDecisionsTransitions,
} from '@op/common';
import { inngest } from '@op/events';
import { logger } from '@op/logging';

/**
 * Checks for incomplete decision-making transitions whose scheduled dates have passed
 * and automatically advances processes to their next phase.
 */
export const processTransitions = inngest.createFunction(
  {
    id: 'decisions-process-transitions',
    name: 'Process Decision Making Phases Transitions',
  },
  // Run every day at midnight. This supports our tier of Inngest which only supports up to
  // 7 days advance scheduling. In the future we can specifically schedule these.
  { cron: '0 0 * * *' },
  async ({ step }) => {
    const result = await step.run('process-phase-transitions', async () => {
      try {
        return await processDecisionsTransitions();
      } finally {
        // Send the phase events before the step ends, even when it fails.
        await flushAnalytics().catch((error) => {
          logger.error('Failed to flush analytics events', { error });
        });
      }
    });

    if (result.failed > 0) {
      logger.error('Some transitions failed to process', {
        processed: result.processed,
        failed: result.failed,
        errors: result.errors,
      });
    }

    const completion = await step.run('complete-ended-decisions', async () => {
      try {
        return await completeEndedDecisions();
      } finally {
        // Send results_published for any results this step wrote.
        await flushAnalytics().catch((error) => {
          logger.error('Failed to flush analytics events', { error });
        });
      }
    });

    if (completion.failed > 0) {
      logger.error('Some ended decisions failed to complete', {
        completed: completion.completed,
        failed: completion.failed,
        errors: completion.errors,
      });
    }

    return {
      processed: result.processed,
      failed: result.failed,
      errors: result.errors,
      completedDecisions: completion.completed,
      completionFailed: completion.failed,
      completionErrors: completion.errors,
    };
  },
);
