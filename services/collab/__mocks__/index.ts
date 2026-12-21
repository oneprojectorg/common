/**
 * Mock collab client for Vitest.
 *
 * - **Vitest**: seed per-doc responses via `mockCollab.setDocResponse()` or
 *   per-fragment responses via `mockCollab.setDocFragmentResponses()`.
 * - Every document is ours (Hocuspocus); unseeded docs throw
 *   `CollabDocumentNotFoundError`. The TipTap Cloud path is not served here:
 *   load the real `@op/collab` with a fake TipTap server for it.
 *
 * @example
 * import { mockCollab } from '@op/collab/testing';
 *
 * // Seed per-fragment JSON (the shape the real client returns):
 * mockCollab.setDocFragmentResponses('doc-id', {
 *   title: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'My Title' }] }] },
 *   category: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Option A' }] }] },
 * });
 *
 * // Or seed a single doc that gets returned for every requested fragment:
 * mockCollab.setDocResponse('doc-id', { type: 'doc', content: [...] });
 */
import { randomUUID } from 'node:crypto';
import * as Y from 'yjs';

import type { TipTapDocument, TipTapFragmentResponse } from '../src/client.js';
import { CollabDocumentNotFoundError } from '../src/collabDocumentNotFoundError';
import type {
  CreatedDocumentVersion,
  DocumentVersionFragments,
  DocumentsFragments,
  createDocumentVersion as createRealDocumentVersion,
} from '../src/documents.js';
import { getFragmentsJson } from '../src/fragmentsJson';

// Re-export so `import { X } from '@op/collab'` resolves when aliased here.
export type {
  TipTapDocument,
  TipTapFragmentResponse,
  TipTapClient,
  TipTapVersion,
  TipTapVersionCreateInput,
} from '../src/client.js';
export type {
  CollabClient,
  CreatedDocumentVersion,
  DocumentVersionFragments,
  DocumentsFragments,
} from '../src/documents.js';
export { CollabDocumentNotFoundError } from '../src/collabDocumentNotFoundError';

// Pure, so the real copy runs against the mock's documents.
export {
  type FragmentCopy,
  type FragmentTextWrite,
  encodeFragmentCopies,
  encodeFragments,
} from '../src/fragmentCopy';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Creates a `TipTapDocument` containing a single paragraph with the given
 * text. Matches the shape TipTap Cloud produces for fragments written via
 * `useCollaborativeFragment` (paragraph-wrapped `Y.XmlElement`).
 *
 * Use this when seeding dropdown/money/category fragment values in tests.
 *
 * @example
 * mockCollab.setDocFragmentResponses('doc-id', {
 *   category: textFragment('Option A'),
 *   budget: textFragment('{"amount":5000,"currency":"USD"}'),
 * });
 */
export function textFragment(text: string): TipTapDocument {
  return {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text }],
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

// Per-doc whole-document responses: every requested fragment gets the same doc.
const docResponses = new Map<string, () => Promise<TipTapDocument>>();

// Per-doc, per-fragment JSON responses.
const docFragmentJsonResponses = new Map<string, TipTapFragmentResponse>();

// Per-fragment JSON, or one whole doc that every requested fragment gets.
type SeededContent =
  | { fragments: TipTapFragmentResponse }
  | { document: TipTapDocument };

// Saved versions keyed by version id.
const versions = new Map<
  string,
  { docName: string; number: number; content: SeededContent }
>();

// Every name passed to `flushDocuments`, in call order.
const flushedDocuments: string[] = [];

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export const mockCollab = {
  /**
   * Set a whole-document mock response for a specific document ID.
   * Every requested fragment receives this same document. Prefer
   * `setDocFragmentResponses` for distinct per-fragment content.
   */
  setDocResponse: (docId: string, data: unknown) => {
    const document = assertTipTapDocument(data);
    docResponses.set(docId, () => Promise.resolve(document));
  },

  /** Seed the saved version `versionId` of a document with one whole doc. */
  setVersionedDocResponse: (
    docId: string,
    versionId: string,
    data: unknown,
  ) => {
    setVersion({
      docName: docId,
      versionId,
      content: { document: assertTipTapDocument(data) },
    });
  },

  /**
   * Set per-fragment JSON responses for a document. Fragments not present in
   * the map are returned as `{ type: 'doc', content: [] }`.
   */
  setDocFragmentResponses: (
    docId: string,
    fragments: TipTapFragmentResponse,
  ) => {
    docFragmentJsonResponses.set(docId, fragments);
  },

  /** Seed the saved version `versionId` of a document with per-fragment JSON. */
  setVersionedDocFragmentResponses: (
    docId: string,
    versionId: string,
    fragments: TipTapFragmentResponse,
  ) => {
    setVersion({ docName: docId, versionId, content: { fragments } });
  },

  /** Set each fragment to one paragraph of text; an empty string is an empty doc. */
  setDocFragments: (docId: string, fragments: Record<string, string>) => {
    docFragmentJsonResponses.set(
      docId,
      Object.fromEntries(
        Object.entries(fragments).map(([key, value]) => [
          key,
          value ? textFragment(value) : { type: 'doc', content: [] },
        ]),
      ),
    );
  },

  /** Makes every read of the document reject with `error`. */
  setDocError: (docId: string, error: Error) => {
    docResponses.set(docId, () => Promise.reject(error));
  },

  /** Every name passed to `flushDocuments`, in call order. */
  flushedDocuments,
};

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

/** The seeded fragments of a document. Unseeded throws `CollabDocumentNotFoundError`. */
async function resolveFragments({
  docName,
  fragmentNames,
}: {
  docName: string;
  fragmentNames: string[];
}): Promise<TipTapFragmentResponse> {
  const content = await getLiveSeed(docName);
  if (!content) {
    throw new CollabDocumentNotFoundError(docName);
  }
  return pickSeededFragments(content, fragmentNames);
}

function pickSeededFragments(
  content: SeededContent,
  fragmentNames: string[],
): TipTapFragmentResponse {
  return Object.fromEntries(
    fragmentNames.map((name) => [
      name,
      'fragments' in content
        ? (content.fragments[name] ?? { type: 'doc', content: [] })
        : content.document,
    ]),
  );
}

function setVersion({
  docName,
  versionId,
  content,
}: {
  docName: string;
  versionId: string;
  content: SeededContent;
}): number {
  const number =
    [...versions.values()].filter((version) => version.docName === docName)
      .length + 1;
  versions.set(versionId, { docName, number, content });
  return number;
}

// ---------------------------------------------------------------------------
// Mock client
// ---------------------------------------------------------------------------

/** Mock createCollabClient, serving the seeded documents. */
export function createCollabClient() {
  return {
    getDocumentFragments: (
      docName: string,
      fragmentNames: string[],
    ): Promise<TipTapFragmentResponse> =>
      resolveFragments({ docName, fragmentNames }),

    /**
     * Live seeds only; an unseeded document or one seeded with an error is
     * absent. No document is a TipTap document here.
     */
    getDocumentsFragments: async (
      docNames: string[],
      fragmentNames: string[],
    ): Promise<DocumentsFragments> => {
      const entries = await Promise.all(
        docNames.map(async (docName) => {
          try {
            return [
              [docName, await resolveFragments({ docName, fragmentNames })],
            ] as const;
          } catch {
            return [];
          }
        }),
      );
      return { documents: new Map(entries.flat()), tipTapDocumentNames: [] };
    },

    /** The seeded saved versions that exist, keyed by version id. */
    getVersionsFragments: async (
      versionIds: string[],
      fragmentNames: string[],
    ): Promise<Map<string, DocumentVersionFragments>> =>
      new Map(
        versionIds.flatMap((versionId) => {
          const version = versions.get(versionId);
          return version
            ? [
                [
                  versionId,
                  {
                    documentName: version.docName,
                    fragments: pickSeededFragments(
                      version.content,
                      fragmentNames,
                    ),
                  },
                ] as const,
              ]
            : [];
        }),
      ),

    /**
     * The seeded JSON (of the saved version `versionId` when given) as a Yjs
     * update; null for a document never seeded or seeded whole. Rejects for
     * a document seeded with `setDocError`.
     */
    getDocumentUpdate: async (
      docName: string,
      options?: { versionId?: string },
    ): Promise<Uint8Array | null> => {
      if (options?.versionId) {
        const version = versions.get(options.versionId);
        return version?.docName === docName && 'fragments' in version.content
          ? encodeFragmentsAsUpdate(version.content.fragments)
          : null;
      }
      const fragments = docFragmentJsonResponses.get(docName);
      if (fragments) {
        return encodeFragmentsAsUpdate(fragments);
      }
      await docResponses.get(docName)?.();
      return null;
    },

    /** Stores the update's fragments as JSON, or `'exists'` if seeded. */
    createDocument: async (
      docName: string,
      update: Uint8Array,
    ): Promise<'created' | 'exists'> => {
      const fragments = getFragmentsJson(update);
      if (docResponses.has(docName) || docFragmentJsonResponses.has(docName)) {
        return 'exists';
      }

      docFragmentJsonResponses.set(docName, fragments);
      return 'created';
    },
  };
}

export function getCollabClient() {
  return createCollabClient();
}

/** Every document is ours in the mock. */
export async function getOwnedDocumentNames(
  docNames: string[],
): Promise<Set<string>> {
  return new Set(docNames);
}

const TIPTAP_PATH_NOT_MOCKED =
  'The @op/collab mock serves every document as ours; load the real @op/collab with a fake TipTap server to test the TipTap path';

/** The TipTap Cloud path is not mocked: see `TIPTAP_PATH_NOT_MOCKED`. */
export function getTipTapClient(): never {
  throw new Error(TIPTAP_PATH_NOT_MOCKED);
}

export function createTipTapClient(): never {
  throw new Error(TIPTAP_PATH_NOT_MOCKED);
}

export async function getCachedDocumentFragments(): Promise<never> {
  throw new Error(TIPTAP_PATH_NOT_MOCKED);
}

export async function invalidateCachedDocumentFragments(): Promise<never> {
  throw new Error(TIPTAP_PATH_NOT_MOCKED);
}

/** Saves the document's live seed as a new version; null when it is not seeded. */
export async function createDocumentVersion({
  documentName,
  fragmentNames,
}: Parameters<
  typeof createRealDocumentVersion
>[0]): Promise<CreatedDocumentVersion | null> {
  const content = await getLiveSeed(documentName);
  if (!content) {
    return null;
  }
  const id = randomUUID();
  const number = setVersion({ docName: documentName, versionId: id, content });
  return { id, number, fragments: pickSeededFragments(content, fragmentNames) };
}

async function getLiveSeed(docName: string): Promise<SeededContent | null> {
  const perFragment = docFragmentJsonResponses.get(docName);
  if (perFragment) {
    return { fragments: perFragment };
  }
  const wholeDocument = docResponses.get(docName);
  return wholeDocument ? { document: await wholeDocument() } : null;
}

/** Mock no-op: records the names in `mockCollab.flushedDocuments`. */
export async function flushDocuments(docNames: string[]): Promise<void> {
  flushedDocuments.push(...docNames);
}

function assertTipTapDocument(value: unknown): TipTapDocument {
  if (
    !isJsonNode(value) ||
    (value.content !== undefined && !Array.isArray(value.content))
  ) {
    throw new Error('Seeded collab document is not a TipTap document');
  }
  return value;
}

// JSON <-> Yjs as y-prosemirror maps it: a node is an `XmlElement` with its
// attrs as attributes; text is an `XmlText` with its marks as formats.

type JsonNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: unknown[];
  text?: string;
  marks?: unknown[];
};

function isJsonNode(value: unknown): value is JsonNode {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    typeof value.type === 'string'
  );
}

/** The fragments as one Yjs update, mapped as y-prosemirror maps ProseMirror JSON. */
export function encodeFragmentsAsUpdate(
  fragments: TipTapFragmentResponse,
): Uint8Array {
  const ydoc = new Y.Doc();
  for (const [name, doc] of Object.entries(fragments)) {
    const nodes = toYNodes(doc.content ?? []);
    if (nodes.length > 0) {
      ydoc.getXmlFragment(name).insert(0, nodes);
    }
  }
  return Y.encodeStateAsUpdate(ydoc);
}

// y-prosemirror stores each non-null attr value as it is; Yjs's default
// element type would only take strings.
type NodeAttributes = Record<string, NonNullable<unknown>>;

function isXmlNode(node: unknown): node is Y.XmlElement | Y.XmlText {
  return node instanceof Y.XmlElement || node instanceof Y.XmlText;
}

function toYNodes(content: unknown[]): Array<Y.XmlElement | Y.XmlText> {
  const nodes: unknown[] = [];
  let text: Y.XmlText | null = null;
  // An unattached `XmlText` reports length 0 until it joins a document.
  let textLength = 0;

  for (const node of content.filter(isJsonNode)) {
    if (node.type === 'text') {
      text ??= new Y.XmlText();
      const value = node.text ?? '';
      text.insert(textLength, value, toFormat(node.marks ?? []));
      textLength += value.length;
      continue;
    }
    if (text) {
      nodes.push(text);
      text = null;
      textLength = 0;
    }
    const element = new Y.XmlElement<NodeAttributes>(node.type);
    for (const [key, value] of Object.entries(node.attrs ?? {})) {
      if (value != null) {
        element.setAttribute(key, value);
      }
    }
    element.insert(0, toYNodes(node.content ?? []));
    nodes.push(element);
  }

  if (text) {
    nodes.push(text);
  }
  return nodes.filter(isXmlNode);
}

function toFormat(marks: unknown[]): Record<string, unknown> {
  return Object.fromEntries(
    marks.filter(isJsonNode).map((mark) => [mark.type, mark.attrs ?? {}]),
  );
}
