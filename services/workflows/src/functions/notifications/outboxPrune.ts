import { pruneOutboxEvents } from '@op/common';
import { inngest } from '@op/events';

export const outboxPrune = inngest.createFunction(
  {
    id: 'outboxPrune',
    name: 'Prune sent outbox events',
    concurrency: { limit: 1 },
  },
  { cron: '15 3 * * *' },
  async ({ step }) => {
    return step.run('prune-outbox-events', async () => pruneOutboxEvents());
  },
);
