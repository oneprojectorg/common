import { db } from '@op/db/client';
import { collaborationDocuments } from '@op/db/schema';

import { CollabDocumentNotFoundError } from './collabDocumentNotFoundError';
import { getFragmentsJson } from './fragmentsJson';

/** One fragment of a collaborative document as ProseMirror JSON. */
export type TipTapDocument = {
  type: string;
  content?: unknown[];
};

/** Requested fragments of one document, keyed by fragment name. */
export type TipTapFragmentResponse = Record<string, TipTapDocument>;

export type TipTapClient = ReturnType<typeof createTipTapClient>;

export function getTipTapClient(): TipTapClient {
  return createTipTapClient();
}

/** Reads and creates collaborative documents in `collaboration_documents`. */
export function createTipTapClient() {
  return {
    /**
     * The requested fragments of the live document; a fragment it does not
     * hold is an empty doc. `version` is ignored until saved versions exist.
     */
    getDocumentFragments: async (
      docName: string,
      fragmentNames: string[],
      _options?: { version?: number },
    ): Promise<TipTapFragmentResponse> => {
      const row = await db.query.collaborationDocuments.findFirst({
        where: { name: docName },
        columns: { fragmentsJson: true },
      });
      if (!row) {
        throw new CollabDocumentNotFoundError(docName);
      }
      return pickFragments({
        docName,
        fragmentsJson: row.fragmentsJson,
        fragmentNames,
      });
    },

    /** The requested fragments of each document that exists, keyed by document name. */
    getDocumentsFragments: async (
      docNames: string[],
      fragmentNames: string[],
    ): Promise<Map<string, TipTapFragmentResponse>> => {
      if (docNames.length === 0) {
        return new Map();
      }
      const rows = await db.query.collaborationDocuments.findMany({
        where: { name: { in: docNames } },
        columns: { name: true, fragmentsJson: true },
      });
      return new Map(
        rows.map(({ name, fragmentsJson }) => [
          name,
          pickFragments({ docName: name, fragmentsJson, fragmentNames }),
        ]),
      );
    },

    /** The live document as a Yjs update; null when it does not exist. `version` is ignored. */
    getDocumentUpdate: async (
      docName: string,
      _options?: { version?: number },
    ): Promise<Uint8Array | null> => {
      const row = await db.query.collaborationDocuments.findFirst({
        where: { name: docName },
        columns: { state: true },
      });
      // The driver gives a `Buffer`; callers get a plain copy.
      return row ? new Uint8Array(row.state) : null;
    },

    /**
     * Creates the document from a Yjs update; `'exists'` writes nothing.
     * Hocuspocus holds a loaded document in memory and is the only writer of
     * an existing one, so an update here would be overwritten or lost.
     */
    createDocument: async (
      docName: string,
      update: Uint8Array,
    ): Promise<'created' | 'exists'> => {
      const inserted = await db
        .insert(collaborationDocuments)
        .values({
          name: docName,
          state: update,
          fragmentsJson: getFragmentsJson(update),
        })
        .onConflictDoNothing({ target: collaborationDocuments.name })
        .returning({ id: collaborationDocuments.id });

      return inserted.length > 0 ? 'created' : 'exists';
    },
  };
}

function pickFragments({
  docName,
  fragmentsJson,
  fragmentNames,
}: {
  docName: string;
  fragmentsJson: unknown;
  fragmentNames: string[];
}): TipTapFragmentResponse {
  if (!isRecord(fragmentsJson)) {
    throw new Error(
      `Collaboration document ${docName} has fragments_json that is not an object`,
    );
  }
  return Object.fromEntries(
    fragmentNames.map((fragmentName) => {
      if (!Object.hasOwn(fragmentsJson, fragmentName)) {
        return [fragmentName, { type: 'doc', content: [] }];
      }
      const fragment = fragmentsJson[fragmentName];
      if (!isTipTapDocument(fragment)) {
        throw new Error(
          `Collaboration document ${docName} has an invalid fragment: ${fragmentName}`,
        );
      }
      return [fragmentName, fragment];
    }),
  );
}

function isTipTapDocument(value: unknown): value is TipTapDocument {
  return (
    isRecord(value) &&
    typeof value.type === 'string' &&
    (value.content === undefined || Array.isArray(value.content))
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
