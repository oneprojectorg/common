import { HocuspocusProvider } from '@hocuspocus/provider';
import type { Server } from '@hocuspocus/server';
import {
  createEmptyDocumentUpdate,
  getFragmentsJson,
} from '@op/collab/fragments';
import {
  generateHocuspocusToken,
  generateInternalToken,
} from '@op/collab/server/hocuspocus';
import { collaborationDocuments } from '@op/db/schema';
import { db, eq } from '@op/db/test';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import * as Y from 'yjs';

import { createCollaborationServer } from './createCollaborationServer';

vi.mock('server-only', () => ({}));

const EXPECTED_FRAGMENTS = {
  title: {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Garden plan' }] },
    ],
  },
  summary: {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { textAlign: 'center' },
        content: [
          { type: 'text', text: 'Grow ' },
          { type: 'text', text: 'food', marks: [{ type: 'bold' }] },
          {
            type: 'text',
            text: ' here',
            marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
          },
        ],
      },
    ],
  },
};

describe('createCollaborationServer', () => {
  it('syncs an edit between clients, stores it in Postgres and loads it after a restart', async () => {
    const documentName = await insertEmptyDocument();

    const firstServer = await startServer();
    const writer = connect({ server: firstServer, documentName });
    const reader = connect({ server: firstServer, documentName });
    await expect.poll(() => writer.isSynced && reader.isSynced).toBe(true);

    writeFragments(writer.document);

    await expect
      .poll(() => getFragmentsJson(Y.encodeStateAsUpdate(reader.document)))
      .toEqual(EXPECTED_FRAGMENTS);
    await expect
      .poll(() => getStoredFragments(documentName), { timeout: 15_000 })
      .toEqual(EXPECTED_FRAGMENTS);

    writer.destroy();
    reader.destroy();
    await firstServer.destroy();

    const secondServer = await startServer();
    onTestFinished(() => secondServer.destroy());
    const restarted = connect({ server: secondServer, documentName });
    onTestFinished(() => restarted.destroy());

    await expect.poll(() => restarted.isSynced).toBe(true);
    expect(getFragmentsJson(Y.encodeStateAsUpdate(restarted.document))).toEqual(
      EXPECTED_FRAGMENTS,
    );
  });

  it('rejects a token for another document and a token it cannot verify', async () => {
    const server = await startServer();
    onTestFinished(() => server.destroy());
    const documentName = `proposal-${randomUUID()}`;

    const tokens = [
      generateHocuspocusToken({
        userId: randomUUID(),
        documentName: `proposal-${randomUUID()}`,
      }),
      'not-a-token',
    ];

    for (const token of tokens) {
      let isRejected = false;
      const provider = connect({
        server,
        documentName,
        token,
        onAuthenticationFailed: () => {
          isRejected = true;
        },
      });
      onTestFinished(() => provider.destroy());

      await expect.poll(() => isRejected).toBe(true);
      expect(provider.isAuthenticated).toBe(false);
    }

    const stored = await db.query.collaborationDocuments.findFirst({
      where: { name: documentName },
    });
    expect(stored).toBeUndefined();
  });

  it('refuses to load a document that has no row and never creates one', async () => {
    const server = await startServer();
    onTestFinished(() => server.destroy());
    const documentName = `proposal-${randomUUID()}`;

    let isRefused = false;
    const provider = connect({
      server,
      documentName,
      onAuthenticationFailed: () => {
        isRefused = true;
      },
    });
    onTestFinished(() => provider.destroy());

    // The token is valid; the load fails, and the server denies the document.
    await expect.poll(() => isRefused).toBe(true);
    expect(provider.isSynced).toBe(false);
    expect(server.hocuspocus.documents.has(documentName)).toBe(false);
    const stored = await db.query.collaborationDocuments.findFirst({
      where: { name: documentName },
    });
    expect(stored).toBeUndefined();
  });
});

describe('POST /internal/flush', () => {
  it('stores an edited document at once instead of after the debounce', async () => {
    const documentName = await insertEmptyDocument();
    const server = await startServer();
    onTestFinished(() => server.destroy());
    const writer = connect({ server, documentName });
    onTestFinished(() => writer.destroy());
    await expect.poll(() => writer.isSynced).toBe(true);

    writeFragments(writer.document);
    await expect
      .poll(() => {
        const loaded = server.hocuspocus.documents.get(documentName);
        return loaded && getFragmentsJson(Y.encodeStateAsUpdate(loaded));
      })
      .toEqual(EXPECTED_FRAGMENTS);
    expect(await getStoredFragments(documentName)).toEqual({});

    const response = await flush({ server, body: { names: [documentName] } });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ flushed: [documentName] });
    expect(await getStoredFragments(documentName)).toEqual(EXPECTED_FRAGMENTS);
  });

  it('skips a document that is not loaded', async () => {
    const server = await startServer();
    onTestFinished(() => server.destroy());
    const documentName = `proposal-${randomUUID()}`;

    const response = await flush({ server, body: { names: [documentName] } });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ flushed: [] });
    expect(await getStoredFragments(documentName)).toBeUndefined();
  });

  it('rejects a missing token, a collaboration token and a token it cannot verify', async () => {
    const server = await startServer();
    onTestFinished(() => server.destroy());
    const documentName = `proposal-${randomUUID()}`;
    const authorizations = [
      null,
      `Bearer ${generateHocuspocusToken({ userId: randomUUID(), documentName })}`,
      'Bearer not-a-token',
      generateInternalToken(),
    ];

    for (const authorization of authorizations) {
      const response = await flush({
        server,
        body: { names: [documentName] },
        authorization,
      });
      expect(response.status).toBe(401);
    }
  });

  it('rejects a body without a list of names', async () => {
    const server = await startServer();
    onTestFinished(() => server.destroy());

    for (const body of [{}, { names: 'proposal-1' }, { names: [1] }, 'x']) {
      const response = await flush({ server, body });
      expect(response.status).toBe(400);
    }
  });
});

async function startServer(): Promise<Server> {
  const server = createCollaborationServer({ port: 0 });
  await server.listen();
  return server;
}

function connect({
  server,
  documentName,
  token = generateHocuspocusToken({ userId: randomUUID(), documentName }),
  onAuthenticationFailed,
}: {
  server: Server;
  documentName: string;
  token?: string;
  onAuthenticationFailed?: () => void;
}): HocuspocusProvider {
  return new HocuspocusProvider({
    url: `ws://127.0.0.1:${server.address.port}`,
    name: documentName,
    document: new Y.Doc(),
    token,
    ...(onAuthenticationFailed && { onAuthenticationFailed }),
  });
}

/** A new proposal's document as the app creates it: a row with an empty doc. */
async function insertEmptyDocument(): Promise<string> {
  const documentName = `proposal-${randomUUID()}`;
  const state = createEmptyDocumentUpdate();
  await db.insert(collaborationDocuments).values({
    name: documentName,
    state,
    fragmentsJson: getFragmentsJson(state),
  });
  onTestFinished(async () => {
    await db
      .delete(collaborationDocuments)
      .where(eq(collaborationDocuments.name, documentName));
  });
  return documentName;
}

function writeFragments(document: Y.Doc) {
  document.transact(() => {
    const titleParagraph = new Y.XmlElement('paragraph');
    titleParagraph.insert(0, [new Y.XmlText('Garden plan')]);
    document.getXmlFragment('title').insert(0, [titleParagraph]);

    const summaryParagraph = new Y.XmlElement('paragraph');
    summaryParagraph.setAttribute('textAlign', 'center');
    const summaryText = new Y.XmlText();
    summaryParagraph.insert(0, [summaryText]);
    document.getXmlFragment('summary').insert(0, [summaryParagraph]);
    summaryText.insert(0, 'Grow ');
    summaryText.insert(5, 'food', { bold: {} });
    summaryText.insert(9, ' here', { link: { href: 'https://example.com' } });
  });
}

async function getStoredFragments(documentName: string) {
  const stored = await db.query.collaborationDocuments.findFirst({
    where: { name: documentName },
    columns: { fragmentsJson: true },
  });
  return stored?.fragmentsJson;
}

function flush({
  server,
  body,
  authorization = `Bearer ${generateInternalToken()}`,
}: {
  server: Server;
  body: unknown;
  /** `null` sends no `Authorization` header. */
  authorization?: string | null;
}): Promise<Response> {
  return fetch(`http://127.0.0.1:${server.address.port}/internal/flush`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(authorization != null ? { Authorization: authorization } : {}),
    },
    body: JSON.stringify(body),
  });
}
