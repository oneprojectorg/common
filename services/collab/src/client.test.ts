import { collaborationDocuments } from '@op/db/schema';
import { db, inArray } from '@op/db/test';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import * as Y from 'yjs';

import { createTipTapClient } from './client';
import { CollabDocumentNotFoundError } from './collabDocumentNotFoundError';

vi.mock('server-only', () => ({}));

const client = createTipTapClient();

const TITLE = {
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Garden plan' }] },
  ],
};
const EMPTY = { type: 'doc', content: [] };

describe('createTipTapClient', () => {
  it('reads the requested fragments of a document and gives an empty doc for one it does not hold', async () => {
    const name = await insertDocument({ title: 'Garden plan' });

    await expect(
      client.getDocumentFragments(name, ['title', 'summary']),
    ).resolves.toEqual({ title: TITLE, summary: EMPTY });
  });

  it('reads the live document when a version is given', async () => {
    const name = await insertDocument({ title: 'Garden plan' });

    await expect(
      client.getDocumentFragments(name, ['title'], { version: 3 }),
    ).resolves.toEqual({ title: TITLE });
  });

  it('throws CollabDocumentNotFoundError for a document without a row', async () => {
    await expect(
      client.getDocumentFragments(`proposal-${randomUUID()}`, ['title']),
    ).rejects.toBeInstanceOf(CollabDocumentNotFoundError);
  });

  it('fails on fragments_json that is not a map of documents', async () => {
    const name = `proposal-${randomUUID()}`;
    deleteOnFinish([name]);
    await db.insert(collaborationDocuments).values({
      name,
      state: encode({}),
      fragmentsJson: { title: 'Garden plan' },
    });

    await expect(client.getDocumentFragments(name, ['title'])).rejects.toThrow(
      'invalid fragment: title',
    );
  });

  it('reads many documents in one call and leaves out those without a row', async () => {
    const first = await insertDocument({ title: 'Garden plan' });
    const second = await insertDocument({ title: 'River walk' });
    const missing = `proposal-${randomUUID()}`;

    const documents = await client.getDocumentsFragments(
      [first, missing, second],
      ['title', 'summary'],
    );

    expect(documents).toEqual(
      new Map([
        [first, { title: TITLE, summary: EMPTY }],
        [
          second,
          {
            title: {
              type: 'doc',
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: 'River walk' }],
                },
              ],
            },
            summary: EMPTY,
          },
        ],
      ]),
    );
  });

  it('reads the stored Yjs state, or null for a document without a row', async () => {
    const name = await insertDocument({ title: 'Garden plan' });

    const update = await client.getDocumentUpdate(name);
    if (!update) {
      throw new Error('Expected an update');
    }
    const ydoc = new Y.Doc();
    Y.applyUpdate(ydoc, update);
    expect(ydoc.getXmlFragment('title').toString()).toBe(
      '<paragraph>Garden plan</paragraph>',
    );
    await expect(
      client.getDocumentUpdate(`proposal-${randomUUID()}`),
    ).resolves.toBeNull();
  });

  it('creates a document with its fragments and never overwrites an existing one', async () => {
    const name = `proposal-${randomUUID()}`;
    deleteOnFinish([name]);

    await expect(
      client.createDocument(name, encode({ title: 'Garden plan' })),
    ).resolves.toBe('created');
    await expect(
      client.createDocument(name, encode({ title: 'River walk' })),
    ).resolves.toBe('exists');

    await expect(client.getDocumentFragments(name, ['title'])).resolves.toEqual(
      { title: TITLE },
    );
  });
});

/** Creates a document whose fragments each hold one paragraph of text. */
async function insertDocument(
  fragments: Record<string, string>,
): Promise<string> {
  const name = `proposal-${randomUUID()}`;
  deleteOnFinish([name]);
  await expect(client.createDocument(name, encode(fragments))).resolves.toBe(
    'created',
  );
  return name;
}

function encode(fragments: Record<string, string>): Uint8Array {
  const ydoc = new Y.Doc();
  for (const [name, text] of Object.entries(fragments)) {
    const paragraph = new Y.XmlElement('paragraph');
    paragraph.insert(0, [new Y.XmlText(text)]);
    ydoc.getXmlFragment(name).insert(0, [paragraph]);
  }
  return Y.encodeStateAsUpdate(ydoc);
}

function deleteOnFinish(names: string[]) {
  onTestFinished(async () => {
    await db
      .delete(collaborationDocuments)
      .where(inArray(collaborationDocuments.name, names));
  });
}
