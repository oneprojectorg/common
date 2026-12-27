import { getUtcDay, queueProjectUpdateDueReminders } from '@op/common';
import { inngest } from '@op/events';

export const sendProjectUpdateDueReminders = inngest.createFunction(
  {
    id: 'projects-update-due-reminders',
    name: 'Send Project Update Due Reminders',
  },
  // After processTransitions (00:00) and the review reminders (00:30).
  { cron: '45 0 * * *' },
  async ({ step }) =>
    step.run('queue-update-due-reminders', () =>
      queueProjectUpdateDueReminders({ today: getUtcDay(new Date()) }),
    ),
);
