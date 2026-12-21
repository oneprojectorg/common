import { HocuspocusProvider } from '@hocuspocus/provider';
import type { Server } from '@hocuspocus/server';
import { generateCollabToken } from '@op/collab/server';
import { collaborationDocuments } from '@op/db/schema';
import { db, eq } from '@op/db/test';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import * as Y from 'yjs';

import { createCollaborationServer } from './createCollaborationServer';
import { getFragmentsJson } from './getFragmentsJson';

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
    const documentName = `proposal-${randomUUID()}`;
    onTestFinished(async () => {
      await db
        .delete(collaborationDocuments)
        .where(eq(collaborationDocuments.name, documentName));
    });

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
      generateCollabToken({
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
});

async function startServer(): Promise<Server> {
  const server = createCollaborationServer({ port: 0 });
  await server.listen();
  return server;
}

function connect({
  server,
  documentName,
  token = generateCollabToken({ userId: randomUUID(), documentName }),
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
