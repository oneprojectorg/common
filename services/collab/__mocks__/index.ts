/**
 * Mock collab client for testing (vitest + e2e).
 *
 * - **Vitest**: seed per-doc responses via `mockCollab.setDocResponse()` or
 *   per-fragment responses via `mockCollab.setDocFragmentResponses()`.
 * - **E2E**: `turbopack.resolveAlias` points `@op/collab` here; `test-proposal-doc` is pre-seeded
 *   with fixture content. Unseeded docs throw `CollabDocumentNotFoundError`.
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
import * as Y from 'yjs';

import type { TipTapDocument, TipTapFragmentResponse } from '../src/client.js';
import { CollabDocumentNotFoundError } from '../src/collabDocumentNotFoundError';
import { getFragmentsJson } from '../src/fragmentsJson';

// Re-export so `import { X } from '@op/collab'` resolves when aliased here.
export type {
  TipTapDocument,
  TipTapFragmentResponse,
  TipTapClient,
} from '../src/client.js';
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
// Fixture content
// ---------------------------------------------------------------------------

/** Fixture content for `test-proposal-doc` (used by e2e tests). */
const E2E_FIXTURE_CONTENT: TipTapDocument = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', marks: [{ type: 'bold' }], text: 'Bold text' },
        { type: 'text', text: ' and ' },
        { type: 'text', marks: [{ type: 'italic' }], text: 'italic text' },
        { type: 'text', text: ' and ' },
        {
          type: 'text',
          marks: [{ type: 'underline' }],
          text: 'underlined text',
        },
      ],
    },
    {
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'First item' }],
            },
          ],
        },
        {
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'Second item' }],
            },
          ],
        },
      ],
    },
    { type: 'horizontalRule' },
    {
      type: 'paragraph',
      content: [
        {
          type: 'text',
          marks: [
            {
              type: 'link',
              attrs: { href: 'https://example.com', target: '_blank' },
            },
          ],
          text: 'Example link',
        },
      ],
    },
    {
      type: 'iframely',
      attrs: { src: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
    },
  ],
};

const E2E_FIXTURE_CONTENT_NO_EMBED: TipTapDocument = {
  type: 'doc',
  content: E2E_FIXTURE_CONTENT.content?.filter(
    (node) =>
      !(
        typeof node === 'object' &&
        node !== null &&
        'type' in node &&
        (node as { type?: unknown }).type === 'iframely'
      ),
  ),
};

const E2E_VERSIONED_FIXTURE_LATEST: TipTapDocument = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [{ type: 'text', text: 'Latest draft content' }],
    },
  ],
};

const E2E_VERSIONED_FIXTURE_V2: TipTapDocument = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [{ type: 'text', text: 'Version 2 checkpoint content' }],
    },
  ],
};

const E2E_LISTING_FIXTURE_FRAGMENTS: TipTapFragmentResponse = {
  title: textFragment('Community Garden Project'),
  budget: textFragment('{"amount":8000,"currency":"USD"}'),
  category: textFragment('Environment'),
  summary: E2E_FIXTURE_CONTENT_NO_EMBED,
};

const E2E_LISTING_FIXTURE_FRAGMENTS_ALT: TipTapFragmentResponse = {
  title: textFragment('Youth Mentorship Program'),
  budget: textFragment('{"amount":12500,"currency":"EUR"}'),
  category: textFragment('Education'),
  summary: E2E_FIXTURE_CONTENT_NO_EMBED,
};

const E2E_VIEW_FIXTURE_FRAGMENTS: TipTapFragmentResponse = {
  title: textFragment('Community Solar Initiative'),
  budget: textFragment('{"amount":10000,"currency":"EUR"}'),
  category: textFragment('Renewable Energy'),
  priority: textFragment('high'),
  region: textFragment('north'),
  summary: E2E_FIXTURE_CONTENT,
};

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

// Per-doc whole-document responses: every requested fragment gets the same doc.
const docResponses = new Map<string, () => Promise<TipTapDocument>>();

// Per-doc, per-fragment JSON responses.
const docFragmentJsonResponses = new Map<string, TipTapFragmentResponse>();

// Per-version, per-doc whole-document responses.
const docVersionResponses = new Map<
  number,
  Map<string, () => Promise<TipTapDocument>>
>();

// Per-version, per-doc, per-fragment JSON responses.
const docVersionFragmentJsonResponses = new Map<
  number,
  Map<string, TipTapFragmentResponse>
>();

// Matched by content: a test cannot know the new document's name.
const createDocumentErrors: Array<{
  matches: (fragments: TipTapFragmentResponse) => boolean;
  error: Error;
}> = [];

// Every name passed to `flushDocuments`, in call order.
const flushedDocuments: string[] = [];

// Pre-seed the well-known e2e doc ID so the Next.js server (separate process)
// returns fixture content without needing cross-process seeding.
docResponses.set('test-proposal-doc', () =>
  Promise.resolve(E2E_FIXTURE_CONTENT),
);
docFragmentJsonResponses.set(
  'test-proposal-listing-doc',
  E2E_LISTING_FIXTURE_FRAGMENTS,
);
docFragmentJsonResponses.set(
  'test-proposal-listing-doc-alt',
  E2E_LISTING_FIXTURE_FRAGMENTS_ALT,
);
docFragmentJsonResponses.set(
  'test-proposal-view-doc',
  E2E_VIEW_FIXTURE_FRAGMENTS,
);
docResponses.set('test-proposal-doc-versioned', () =>
  Promise.resolve(E2E_VERSIONED_FIXTURE_LATEST),
);
docVersionResponses.set(
  2,
  new Map([
    [
      'test-proposal-doc-versioned',
      () => Promise.resolve(E2E_VERSIONED_FIXTURE_V2),
    ],
  ]),
);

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

  /** Set a whole-document mock response for a specific document version. */
  setVersionedDocResponse: (docId: string, version: number, data: unknown) => {
    const document = assertTipTapDocument(data);
    const docsForVersion = docVersionResponses.get(version) ?? new Map();
    docsForVersion.set(docId, () => Promise.resolve(document));
    docVersionResponses.set(version, docsForVersion);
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

  /**
   * Set per-fragment JSON responses for a specific document version. Only
   * the mock serves versions; the real client reads the live document.
   */
  setVersionedDocFragmentResponses: (
    docId: string,
    version: number,
    fragments: TipTapFragmentResponse,
  ) => {
    const docsForVersion =
      docVersionFragmentJsonResponses.get(version) ?? new Map();
    docsForVersion.set(docId, fragments);
    docVersionFragmentJsonResponses.set(version, docsForVersion);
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

  /** Makes `createDocument` throw `error` for documents that `matches`. */
  setCreateDocumentError: (
    matches: (fragments: TipTapFragmentResponse) => boolean,
    error: Error,
  ) => {
    createDocumentErrors.push({ matches, error });
  },

  /** Every name passed to `flushDocuments`, in call order. */
  flushedDocuments,
};

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

/**
 * The seeded fragments of a document: a versioned seed when `version` has
 * one, else the live seed. Unseeded throws `CollabDocumentNotFoundError`.
 */
async function resolveFragments({
  docName,
  fragmentNames,
  version,
}: {
  docName: string;
  fragmentNames: string[];
  version?: number;
}): Promise<TipTapFragmentResponse> {
  const perFragment =
    (version != null
      ? docVersionFragmentJsonResponses.get(version)?.get(docName)
      : undefined) ?? docFragmentJsonResponses.get(docName);
  if (perFragment) {
    return Object.fromEntries(
      fragmentNames.map((name) => [
        name,
        perFragment[name] ?? { type: 'doc', content: [] },
      ]),
    );
  }

  const wholeDocument =
    (version != null
      ? docVersionResponses.get(version)?.get(docName)
      : undefined) ?? docResponses.get(docName);
  if (!wholeDocument) {
    throw new CollabDocumentNotFoundError(docName);
  }
  const document = await wholeDocument();
  return Object.fromEntries(fragmentNames.map((name) => [name, document]));
}

// ---------------------------------------------------------------------------
// Mock client
// ---------------------------------------------------------------------------

/** Mock createTipTapClient, serving the seeded documents. */
export function createTipTapClient() {
  return {
    /** `version` picks a versioned seed when one exists, unlike the real client. */
    getDocumentFragments: (
      docName: string,
      fragmentNames: string[],
      options?: { version?: number },
    ): Promise<TipTapFragmentResponse> =>
      resolveFragments({ docName, fragmentNames, version: options?.version }),

    /** Live seeds only; an unseeded document or one seeded with an error is absent. */
    getDocumentsFragments: async (
      docNames: string[],
      fragmentNames: string[],
    ): Promise<Map<string, TipTapFragmentResponse>> => {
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
      return new Map(entries.flat());
    },

    /**
     * The seeded JSON as a Yjs update; null for a document never seeded or
     * seeded whole. Rejects for a document seeded with `setDocError`.
     */
    getDocumentUpdate: async (
      docName: string,
      options?: { version?: number },
    ): Promise<Uint8Array | null> => {
      const version = options?.version;
      const fragments =
        (version != null
          ? docVersionFragmentJsonResponses.get(version)?.get(docName)
          : undefined) ?? docFragmentJsonResponses.get(docName);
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
      const failure = createDocumentErrors.find(({ matches }) =>
        matches(fragments),
      );
      if (failure) {
        throw failure.error;
      }

      if (docResponses.has(docName) || docFragmentJsonResponses.has(docName)) {
        return 'exists';
      }

      docFragmentJsonResponses.set(docName, fragments);
      return 'created';
    },
  };
}

export function getTipTapClient() {
  return createTipTapClient();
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

function encodeFragmentsAsUpdate(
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
