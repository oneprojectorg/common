import { relayOutboxEvents } from '@op/common';
import { inngest } from '@op/events';

export const outboxRelay = inngest.createFunction(
  {
    id: 'outboxRelay',
    name: 'Relay outbox events',
    concurrency: { limit: 1 },
    // The next sweep is the retry. Inngest retries would multiply the failed
    // runs when the relay cannot reach the outbox at all.
    retries: 0,
  },
  { cron: '*/2 * * * *' },
  async ({ step }) => {
    return step.run('relay-outbox-events', async () =>
      relayOutboxEvents({
        send: async (event) => {
          await inngest.send(event);
        },
      }),
    );
  },
);
