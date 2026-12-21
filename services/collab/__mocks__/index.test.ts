import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import type { TipTapFragmentResponse } from '../src/client';
import {
  CollabDocumentNotFoundError,
  createDocumentVersion,
  createCollabClient,
  flushDocuments,
  mockCollab,
  textFragment,
} from './index';

const client = createCollabClient();

/** Seeds `fragments`, reads them as an update and stores it as a new document. */
async function roundTrip(
  fragments: TipTapFragmentResponse,
): Promise<TipTapFragmentResponse> {
  const sourceName = `source-${randomUUID()}`;
  const copyName = `copy-${randomUUID()}`;
  mockCollab.setDocFragmentResponses(sourceName, fragments);

  const update = await client.getDocumentUpdate(sourceName);
  if (!update) {
    throw new Error('Expected an update');
  }
  await expect(
    client.createDocument(copyName, new Uint8Array(update)),
  ).resolves.toBe('created');

  return client.getDocumentFragments(copyName, Object.keys(fragments));
}

describe('mock TipTap client', () => {
  it('keeps adjacent text runs with different marks in their order', async () => {
    const fragments: TipTapFragmentResponse = {
      summary: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Plant ' },
              { type: 'text', marks: [{ type: 'bold' }], text: 'trees' },
              {
                type: 'text',
                marks: [
                  {
                    type: 'link',
                    attrs: { href: 'https://example.org/river' },
                  },
                ],
                text: ' by the river',
              },
            ],
          },
          {
            type: 'paragraph',
            content: [
              { type: 'text', marks: [{ type: 'italic' }], text: 'Second' },
              { type: 'text', text: ' paragraph' },
            ],
          },
        ],
      },
    };

    await expect(roundTrip(fragments)).resolves.toEqual(fragments);
  });

  it('keeps numeric and structured node attributes as they are', async () => {
    const fragments: TipTapFragmentResponse = {
      summary: {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 2 },
            content: [{ type: 'text', text: 'Goals' }],
          },
          {
            type: 'image',
            attrs: {
              src: 'https://example.org/map.png',
              size: { width: 640, height: 480 },
              tags: ['map', 'river'],
            },
          },
        ],
      },
    };

    await expect(roundTrip(fragments)).resolves.toEqual(fragments);
  });

  it('leaves out a null node attribute, as y-prosemirror does', async () => {
    await expect(
      roundTrip({
        summary: {
          type: 'doc',
          content: [
            {
              type: 'codeBlock',
              attrs: { language: null, wrap: false },
              content: [{ type: 'text', text: 'x = 1' }],
            },
          ],
        },
      }),
    ).resolves.toEqual({
      summary: {
        type: 'doc',
        content: [
          {
            type: 'codeBlock',
            attrs: { wrap: false },
            content: [{ type: 'text', text: 'x = 1' }],
          },
        ],
      },
    });
  });
});

describe('mock collab reads', () => {
  it('throws CollabDocumentNotFoundError for a document never seeded', async () => {
    await expect(
      client.getDocumentFragments(`missing-${randomUUID()}`, ['title']),
    ).rejects.toBeInstanceOf(CollabDocumentNotFoundError);
  });

  it('reads many documents and leaves out unseeded and failing ones', async () => {
    const perFragment = `doc-${randomUUID()}`;
    const whole = `doc-${randomUUID()}`;
    const failing = `doc-${randomUUID()}`;
    mockCollab.setDocFragmentResponses(perFragment, {
      title: textFragment('Garden plan'),
    });
    mockCollab.setDocResponse(whole, textFragment('River walk'));
    mockCollab.setDocError(failing, new Error('read failed'));

    const { documents, tipTapDocumentNames } =
      await client.getDocumentsFragments(
        [perFragment, whole, failing, `missing-${randomUUID()}`],
        ['title', 'summary'],
      );

    expect(tipTapDocumentNames).toEqual([]);
    expect(documents).toEqual(
      new Map([
        [
          perFragment,
          {
            title: textFragment('Garden plan'),
            summary: { type: 'doc', content: [] },
          },
        ],
        [
          whole,
          {
            title: textFragment('River walk'),
            summary: textFragment('River walk'),
          },
        ],
      ]),
    );
  });

  it('serves a versioned seed only by its version id', async () => {
    const name = `doc-${randomUUID()}`;
    const versionId = randomUUID();
    mockCollab.setDocFragmentResponses(name, { title: textFragment('Live') });
    mockCollab.setVersionedDocFragmentResponses(name, versionId, {
      title: textFragment('Version 2'),
    });

    await expect(
      client.getVersionsFragments([versionId, randomUUID()], ['title']),
    ).resolves.toEqual(
      new Map([
        [
          versionId,
          {
            documentName: name,
            fragments: { title: textFragment('Version 2') },
          },
        ],
      ]),
    );
    await expect(
      client.getDocumentsFragments([name], ['title']),
    ).resolves.toEqual({
      documents: new Map([[name, { title: textFragment('Live') }]]),
      tipTapDocumentNames: [],
    });
  });

  it('saves the live seed as a numbered version, and none for an unseeded document', async () => {
    const name = `doc-${randomUUID()}`;
    mockCollab.setDocFragmentResponses(name, { title: textFragment('Live') });

    const version = await createDocumentVersion({
      documentName: name,
      fragmentNames: ['title'],
    });
    mockCollab.setDocFragmentResponses(name, { title: textFragment('Later') });

    expect(version).toEqual({
      id: expect.any(String),
      number: 1,
      fragments: { title: textFragment('Live') },
    });
    await expect(
      client.getVersionsFragments([version?.id ?? ''], ['title']),
    ).resolves.toEqual(
      new Map([
        [
          version?.id,
          { documentName: name, fragments: { title: textFragment('Live') } },
        ],
      ]),
    );
    await expect(
      createDocumentVersion({
        documentName: `doc-${randomUUID()}`,
        fragmentNames: ['title'],
      }),
    ).resolves.toBeNull();
  });

  it('records the names passed to flushDocuments', async () => {
    const name = `doc-${randomUUID()}`;

    await flushDocuments([name]);

    expect(mockCollab.flushedDocuments).toContain(name);
  });
});
