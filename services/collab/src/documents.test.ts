import {
  CollaborationDocumentVersionKind,
  collaborationDocumentVersions,
  collaborationDocuments,
} from '@op/db/schema';
import { db, eq, inArray } from '@op/db/test';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import * as Y from 'yjs';

import { CollabDocumentNotFoundError } from './collabDocumentNotFoundError';
import {
  createCollabClient,
  createDocumentVersion,
  getOwnedDocumentNames,
} from './documents';

vi.mock('server-only', () => ({}));

const client = createCollabClient();

const TITLE = {
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Garden plan' }] },
  ],
};
const EMPTY = { type: 'doc', content: [] };

describe('createCollabClient', () => {
  it('reads the requested fragments of a document and gives an empty doc for one it does not hold', async () => {
    const name = await insertDocument({ title: 'Garden plan' });

    await expect(
      client.getDocumentFragments(name, ['title', 'summary']),
    ).resolves.toEqual({ title: TITLE, summary: EMPTY });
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

  it('reads many documents in one call and names those without a row as TipTap documents', async () => {
    const first = await insertDocument({ title: 'Garden plan' });
    const second = await insertDocument({ title: 'River walk' });
    const missing = `proposal-${randomUUID()}`;

    const { documents, tipTapDocumentNames } =
      await client.getDocumentsFragments(
        [first, missing, second, missing],
        ['title', 'summary'],
      );

    expect(tipTapDocumentNames).toEqual([missing]);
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

  it('names the documents that have a row as ours', async () => {
    const ours = await insertDocument({ title: 'Garden plan' });
    const tipTap = `proposal-${randomUUID()}`;

    await expect(getOwnedDocumentNames([ours, tipTap, ours])).resolves.toEqual(
      new Set([ours]),
    );
    await expect(getOwnedDocumentNames([])).resolves.toEqual(new Set());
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

  it('saves numbered copies of the stored document and reads them by id', async () => {
    const name = await insertDocument({ title: 'Garden plan' });
    const [document] = await db
      .select()
      .from(collaborationDocuments)
      .where(eq(collaborationDocuments.name, name));
    if (!document) {
      throw new Error('Expected the document row');
    }

    const first = await saveVersion(name);
    await db
      .update(collaborationDocuments)
      .set({
        state: encode({ title: 'River walk' }),
        fragmentsJson: { title: textDoc('River walk') },
      })
      .where(eq(collaborationDocuments.name, name));
    const second = await saveVersion(name);

    expect(first).toEqual({
      id: expect.any(String),
      number: 1,
      fragments: { title: TITLE, summary: EMPTY },
    });
    expect(second?.number).toBe(2);

    const [row] = await db
      .select()
      .from(collaborationDocumentVersions)
      .where(eq(collaborationDocumentVersions.id, first?.id ?? ''));
    expect(row).toMatchObject({
      documentId: document.id,
      kind: CollaborationDocumentVersionKind.SUBMITTED,
      fragmentsJson: document.fragmentsJson,
      createdByProfileId: null,
    });
    expect(Buffer.from(row?.state ?? [])).toEqual(Buffer.from(document.state));

    const missingId = randomUUID();
    await expect(
      client.getVersionsFragments(
        [first?.id ?? '', second?.id ?? '', missingId],
        ['title'],
      ),
    ).resolves.toEqual(
      new Map([
        [first?.id, { documentName: name, fragments: { title: TITLE } }],
        [
          second?.id,
          {
            documentName: name,
            fragments: { title: textDoc('River walk') },
          },
        ],
      ]),
    );

    const update = await client.getDocumentUpdate(name, {
      versionId: first?.id,
    });
    expect(Buffer.from(update ?? [])).toEqual(Buffer.from(document.state));
    await expect(
      client.getDocumentUpdate(`proposal-${randomUUID()}`, {
        versionId: first?.id,
      }),
    ).resolves.toBeNull();
    await expect(
      client.getDocumentUpdate(name, { versionId: missingId }),
    ).resolves.toBeNull();
  });

  it('saves no version of a document without a row', async () => {
    await expect(saveVersion(`proposal-${randomUUID()}`)).resolves.toBeNull();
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

function saveVersion(documentName: string) {
  return db.transaction((tx) =>
    createDocumentVersion({
      tx,
      documentName,
      kind: CollaborationDocumentVersionKind.SUBMITTED,
      createdByProfileId: null,
      fragmentNames: ['title', 'summary'],
    }),
  );
}

function textDoc(text: string) {
  return {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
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
