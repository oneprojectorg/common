import type { Hocuspocus } from '@hocuspocus/server';
import { verifyInternalToken } from '@op/collab/verify';
import { logger } from '@op/logging';
import type { IncomingMessage, ServerResponse } from 'node:http';

const MAX_BODY_BYTES = 1_000_000;

/**
 * `POST /internal/flush` with `{ names }`: stores each named document that is
 * loaded now instead of after the debounce, and answers once every store ran.
 */
export async function handleFlushRequest({
  request,
  response,
  instance,
}: {
  request: IncomingMessage;
  response: ServerResponse;
  instance: Hocuspocus;
}): Promise<void> {
  if (!isAuthorized(request)) {
    sendJson({ response, status: 401, body: { error: 'Unauthorized' } });
    return;
  }

  const names = await readNames(request);
  if (!names) {
    sendJson({ response, status: 400, body: { error: 'Invalid body' } });
    return;
  }

  const flushed: string[] = [];
  const failed: string[] = [];
  await Promise.all(
    [...new Set(names)].map(async (name) => {
      const document = instance.documents.get(name);
      if (!document || document.isLoading) {
        return;
      }
      // With `immediately` the store replaces the pending debounced one and
      // waits for a store already running, so it saves the latest state.
      await instance.storeDocumentHooks(
        document,
        {
          instance,
          clientsCount: document.getConnectionsCount(),
          document,
          documentName: name,
          lastContext: {},
          lastTransactionOrigin: undefined,
        },
        true,
      );
      // Hocuspocus catches a failed store and keeps the document for a retry.
      if (instance.failedStores.has(name)) {
        failed.push(name);
      } else {
        flushed.push(name);
      }
    }),
  );

  if (failed.length > 0) {
    logger.error('Collaboration document flush failed', { failed });
    sendJson({ response, status: 500, body: { flushed, failed } });
    return;
  }
  sendJson({ response, status: 200, body: { flushed } });
}

function isAuthorized(request: IncomingMessage): boolean {
  const authorization = request.headers.authorization;
  if (!authorization?.startsWith('Bearer ')) {
    return false;
  }
  try {
    verifyInternalToken(authorization.slice('Bearer '.length));
    return true;
  } catch (error) {
    logger.warn('Internal token rejected', { error });
    return false;
  }
}

async function readNames(request: IncomingMessage): Promise<string[] | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    if (!(chunk instanceof Buffer)) {
      return null;
    }
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      return null;
    }
    chunks.push(chunk);
  }

  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
  if (
    typeof body !== 'object' ||
    body === null ||
    !('names' in body) ||
    !Array.isArray(body.names) ||
    !body.names.every(
      (name): name is string => typeof name === 'string' && name !== '',
    )
  ) {
    return null;
  }
  return body.names;
}

function sendJson({
  response,
  status,
  body,
}: {
  response: ServerResponse;
  status: number;
  body: unknown;
}) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}
