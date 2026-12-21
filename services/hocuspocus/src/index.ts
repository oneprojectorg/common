import { logger } from '@op/logging';
import { registerObservability } from '@op/logging/instrumentation';

import { createCollaborationServer } from './createCollaborationServer';

registerObservability({ defaultServiceName: 'hocuspocus' });

const DEFAULT_PORT = 4400;

const port = getPort(process.env.HOCUSPOCUS_PORT);
const server = createCollaborationServer({ port });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void shutdown(signal));
}

await server.listen();
logger.info('Hocuspocus server listening', { port });

async function shutdown(signal: NodeJS.Signals) {
  logger.info('Hocuspocus server shutting down', { signal });
  // Closes connections and runs every pending debounced store before it resolves.
  await server.destroy();
  await logger.flush();
  process.exit(0);
}

function getPort(value: string | undefined): number {
  if (value === undefined || value === '') {
    return DEFAULT_PORT;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65_535) {
    throw new Error(`HOCUSPOCUS_PORT is not a valid port: ${value}`);
  }
  return parsed;
}
