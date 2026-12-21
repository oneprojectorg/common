import { type TransactionType, and, db, eq, inArray, sql } from '@op/db/client';
import {
  type CollaborationDocumentVersionKind,
  collaborationDocumentVersions,
  collaborationDocuments,
} from '@op/db/schema';

import type { TipTapDocument, TipTapFragmentResponse } from './client';
import { CollabDocumentNotFoundError } from './collabDocumentNotFoundError';
import { getFragmentsJson } from './fragmentsJson';

/** Requested fragments of one saved version and the document it belongs to. */
export type DocumentVersionFragments = {
  documentName: string;
  fragments: TipTapFragmentResponse;
};

/** The documents with a row, and the names without one. */
export type DocumentsFragments = {
  documents: Map<string, TipTapFragmentResponse>;
  tipTapDocumentNames: string[];
};

/** A saved version and the requested fragments of its copy. */
export type CreatedDocumentVersion = {
  id: string;
  number: number;
  fragments: TipTapFragmentResponse;
};

export type CollabClient = ReturnType<typeof createCollabClient>;

export function getCollabClient(): CollabClient {
  return createCollabClient();
}

/**
 * The names that have a `collaboration_documents` row, in one query. A
 * document with a row is ours (Hocuspocus); one without is on TipTap Cloud.
 */
export async function getOwnedDocumentNames(
  docNames: string[],
): Promise<Set<string>> {
  if (docNames.length === 0) {
    return new Set();
  }
  const rows = await db.query.collaborationDocuments.findMany({
    where: { name: { in: [...new Set(docNames)] } },
    columns: { name: true },
  });
  return new Set(rows.map(({ name }) => name));
}

/** Reads and creates collaborative documents in `collaboration_documents`. */
export function createCollabClient() {
  return {
    /**
     * The requested fragments of the live document; a fragment it does not
     * hold is an empty doc.
     */
    getDocumentFragments: async (
      docName: string,
      fragmentNames: string[],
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

    /**
     * The requested fragments of each document with a row, keyed by document
     * name, and the names without a row: TipTap Cloud documents.
     */
    getDocumentsFragments: async (
      docNames: string[],
      fragmentNames: string[],
    ): Promise<DocumentsFragments> => {
      if (docNames.length === 0) {
        return { documents: new Map(), tipTapDocumentNames: [] };
      }
      const rows = await db.query.collaborationDocuments.findMany({
        where: { name: { in: docNames } },
        columns: { name: true, fragmentsJson: true },
      });
      const documents = new Map(
        rows.map(({ name, fragmentsJson }) => [
          name,
          pickFragments({ docName: name, fragmentsJson, fragmentNames }),
        ]),
      );
      return {
        documents,
        tipTapDocumentNames: [
          ...new Set(docNames.filter((name) => !documents.has(name))),
        ],
      };
    },

    /**
     * The requested fragments of each saved version that exists, keyed by
     * version id, with the name of the document it belongs to.
     */
    getVersionsFragments: async (
      versionIds: string[],
      fragmentNames: string[],
    ): Promise<Map<string, DocumentVersionFragments>> => {
      if (versionIds.length === 0) {
        return new Map();
      }
      // A join, which `db.query` cannot select without a relation.
      const rows = await db
        .select({
          id: collaborationDocumentVersions.id,
          documentName: collaborationDocuments.name,
          fragmentsJson: collaborationDocumentVersions.fragmentsJson,
        })
        .from(collaborationDocumentVersions)
        .innerJoin(
          collaborationDocuments,
          eq(
            collaborationDocuments.id,
            collaborationDocumentVersions.documentId,
          ),
        )
        .where(inArray(collaborationDocumentVersions.id, versionIds));
      return new Map(
        rows.map(({ id, documentName, fragmentsJson }) => [
          id,
          {
            documentName,
            fragments: pickFragments({
              docName: documentName,
              fragmentsJson,
              fragmentNames,
            }),
          },
        ]),
      );
    },

    /**
     * The document as a Yjs update: the saved version `versionId` of it when
     * given, else the live document. Null when that does not exist.
     */
    getDocumentUpdate: async (
      docName: string,
      options?: { versionId?: string },
    ): Promise<Uint8Array | null> => {
      const state = options?.versionId
        ? await getVersionState({ docName, versionId: options.versionId })
        : (
            await db.query.collaborationDocuments.findFirst({
              where: { name: docName },
              columns: { state: true },
            })
          )?.state;
      // The driver gives a `Buffer`; callers get a plain copy.
      return state ? new Uint8Array(state) : null;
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

/**
 * Saves a copy of the stored document as its next version, inside the
 * caller's transaction. Locks the document row, so the Hocuspocus service
 * waits to store it until the transaction ends. Null when the document has
 * no row; then nothing is written.
 */
export async function createDocumentVersion({
  tx,
  documentName,
  kind,
  createdByProfileId,
  fragmentNames,
}: {
  tx: TransactionType;
  documentName: string;
  kind: CollaborationDocumentVersionKind;
  /** The profile that made the version; null when none did. */
  createdByProfileId: string | null;
  /** Fragments to return from the copy. */
  fragmentNames: string[];
}): Promise<CreatedDocumentVersion | null> {
  const [document] = await tx
    .select({ id: collaborationDocuments.id })
    .from(collaborationDocuments)
    .where(eq(collaborationDocuments.name, documentName))
    .for('update');
  if (!document) {
    return null;
  }

  // The copy stays in Postgres. The select lists every column in table order.
  const [version] = await tx
    .insert(collaborationDocumentVersions)
    .select(
      sql`select
        gen_random_uuid(),
        source.id,
        coalesce(
          (select max(existing.number) from ${collaborationDocumentVersions} existing
            where existing.document_id = source.id),
          0
        ) + 1,
        ${kind}::collaboration_document_version_kind,
        source.state,
        source.fragments_json,
        ${createdByProfileId}::uuid,
        now()
      from ${collaborationDocuments} source
      where source.id = ${document.id}`,
    )
    .returning({
      id: collaborationDocumentVersions.id,
      number: collaborationDocumentVersions.number,
      fragmentsJson: collaborationDocumentVersions.fragmentsJson,
    });
  if (!version) {
    throw new Error(`Failed to save a version of ${documentName}`);
  }

  return {
    id: version.id,
    number: version.number,
    fragments: pickFragments({
      docName: documentName,
      fragmentsJson: version.fragmentsJson,
      fragmentNames,
    }),
  };
}

async function getVersionState({
  docName,
  versionId,
}: {
  docName: string;
  versionId: string;
}): Promise<Uint8Array | undefined> {
  const [row] = await db
    .select({ state: collaborationDocumentVersions.state })
    .from(collaborationDocumentVersions)
    .innerJoin(
      collaborationDocuments,
      eq(collaborationDocuments.id, collaborationDocumentVersions.documentId),
    )
    .where(
      and(
        eq(collaborationDocumentVersions.id, versionId),
        eq(collaborationDocuments.name, docName),
      ),
    );
  return row?.state;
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
