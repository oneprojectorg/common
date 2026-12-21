import { Database } from '@hocuspocus/extension-database';
import { Server } from '@hocuspocus/server';
import { getFragmentsJson } from '@op/collab/fragments';
import { verifyCollabToken } from '@op/collab/verify';
import { db } from '@op/db';
import { collaborationDocuments } from '@op/db/schema';
import { logger } from '@op/logging';
import { eq } from 'drizzle-orm';

import { handleFlushRequest } from './handleFlushRequest';

type ConnectionContext = {
  userId: string;
};

export function createCollaborationServer({
  port,
}: {
  port: number;
}): Server<ConnectionContext> {
  return new Server<ConnectionContext>({
    port,
    quiet: true,
    stopOnSignals: false,
    async onRequest({ request, response, instance }) {
      if (request.method === 'GET' && request.url === '/health') {
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ status: 'ok' }));
        // An empty rejection is how a hook tells Hocuspocus the response is sent.
        return Promise.reject();
      }
      if (request.method === 'POST' && request.url === '/internal/flush') {
        try {
          await handleFlushRequest({ request, response, instance });
        } catch (error) {
          logger.error('Collaboration flush request failed', { error });
          if (!response.headersSent) {
            response.writeHead(500, { 'Content-Type': 'application/json' });
          }
          response.end();
        }
        return Promise.reject();
      }
    },
    async onAuthenticate({ token, documentName }) {
      try {
        return verifyCollabToken(token, documentName);
      } catch (error) {
        logger.warn('Collaboration token rejected', { documentName, error });
        throw error;
      }
    },
    extensions: [
      new Database({
        // A document without a row is on TipTap Cloud: never load it, so a
        // store can never create its row.
        async fetch({ documentName }) {
          const document = await db.query.collaborationDocuments.findFirst({
            where: { name: documentName },
            columns: { state: true },
          });
          if (!document) {
            logger.warn('Collaboration document has no row', { documentName });
            throw new Error(
              `Collaboration document has no row: ${documentName}`,
            );
          }
          return document.state;
        },
        async store({ documentName, state }) {
          try {
            const fragmentsJson = getFragmentsJson(state);
            await db
              .update(collaborationDocuments)
              .set({
                state,
                fragmentsJson,
                updatedAt: new Date().toISOString(),
              })
              .where(eq(collaborationDocuments.name, documentName));
          } catch (error) {
            logger.error('Collaboration document store failed', {
              documentName,
              error,
            });
            throw error;
          }
        },
      }),
    ],
  });
}
