import {
  type DocumentVersionFragments,
  type TipTapDocument,
  type TipTapFragmentResponse,
  getCachedDocumentFragments,
  getCollabClient,
  getTipTapClient,
} from '@op/collab';
import { logger } from '@op/logging';
import pMap from 'p-map';

import { getProposalFragmentNames } from './getProposalFragmentNames';
import { parseProposalData } from './proposalDataSchema';
import type { FormJsonSchema } from './types';

const EMPTY_DOCUMENT: TipTapDocument = { type: 'doc', content: [] };

/** Caps the ids in the missing-documents log line; the count is always exact. */
const MAX_LOGGED_DOC_IDS = 20;

/**
 * Proposal document content can be either TipTap JSON or legacy HTML, or a
 * sentinel marking the document as temporarily unavailable.
 *
 * A document with no stored row can mean two different things that look
 * identical at the moment of the read: the collaboration server has not stored
 * it yet (transient — it will appear), or it is genuinely gone (permanent). The caller picks how to handle that via
 * `onFetchError`:
 * - `'omit'` (default): the failing proposal is left out of the returned map
 *   (its `documentContent` is undefined). Used by list reads so a single
 *   unavailable document can't break the entire list.
 * - `'unavailable'`: the proposal is mapped to `{ type: 'unavailable' }`.
 *   Used by the single-proposal viewer so the rest of the proposal still
 *   renders while the client polls for the document, and only shows a
 *   "content not found" state once a bounded wait elapses — instead of
 *   flashing an error the instant a still-syncing document 404s.
 */
export type ProposalDocumentContent =
  | { type: 'json'; fragments: TipTapFragmentResponse }
  | { type: 'html'; content: string }
  | { type: 'unavailable' };

export interface GetProposalDocumentsContentOptions {
  /**
   * What to do when a collaboration document has no stored row.
   * Defaults to `'omit'`.
   */
  onFetchError?: 'omit' | 'unavailable';
}

/**
 * Fetch document contents for proposals, handling both collaboration docs
 * and legacy HTML descriptions.
 *
 * - Proposals with `collaborationDocId`: documents with a
 *   `collaboration_documents` row are read in one query; those without one
 *   are fetched from TipTap with controlled concurrency
 * - Proposals with `description`: returned as HTML content (no network call)
 * - Proposals with neither: not included in the returned map
 *
 * @returns Map of proposalId -> DocumentContent
 */
export async function getProposalDocumentsContent(
  proposals: Array<{
    id: string;
    proposalData: unknown;
    formSchema?: FormJsonSchema | null;
    /** A uuid reads our saved version; a number reads that TipTap version. */
    collaborationDocVersionId?: number | string;
  }>,
  options: GetProposalDocumentsContentOptions = {},
): Promise<Map<string, ProposalDocumentContent>> {
  const { onFetchError = 'omit' } = options;
  const documentContentMap = new Map<string, ProposalDocumentContent>();

  const requests: Array<{
    id: string;
    collaborationDocId: string;
    collaborationDocVersionId?: number | string;
    formSchema?: FormJsonSchema | null;
    fragmentNames: string[];
  }> = [];

  for (const proposal of proposals) {
    const parsed = parseProposalData(proposal.proposalData);

    if (parsed.collaborationDocId) {
      requests.push({
        id: proposal.id,
        collaborationDocId: parsed.collaborationDocId,
        collaborationDocVersionId: proposal.collaborationDocVersionId,
        formSchema: proposal.formSchema,
        fragmentNames: proposal.formSchema
          ? getProposalFragmentNames(proposal.formSchema)
          : ['default'],
      });
    } else if (parsed.description) {
      documentContentMap.set(proposal.id, {
        type: 'html',
        content: parsed.description,
      });
    }
  }

  if (requests.length > 0) {
    // A database error rejects the whole call.
    const client = getCollabClient();
    const allFragmentNames = [
      ...new Set(requests.flatMap((request) => request.fragmentNames)),
    ];
    // A uuid is our version, so its document is ours. Any other request
    // reads the live row, whose absence makes it a TipTap document.
    const [{ documents, tipTapDocumentNames }, versions] = await Promise.all([
      client.getDocumentsFragments(
        [
          ...new Set(
            requests
              .filter((request) => !isOurVersionId(request))
              .map((request) => request.collaborationDocId),
          ),
        ],
        allFragmentNames,
      ),
      client.getVersionsFragments(
        [
          ...new Set(
            requests.flatMap((request) =>
              isOurVersionId(request)
                ? [request.collaborationDocVersionId]
                : [],
            ),
          ),
        ],
        allFragmentNames,
      ),
    ]);
    const tipTapNames = new Set(tipTapDocumentNames);

    const missingDocIds: string[] = [];
    for (const request of requests) {
      const { id, collaborationDocId, fragmentNames } = request;
      if (!isOurVersionId(request) && tipTapNames.has(collaborationDocId)) {
        continue;
      }
      // A number on our document is a TipTap version from before the
      // document moved to us: read the live document.
      const documentFragments = isOurVersionId(request)
        ? getVersionFragments({
            versions,
            versionId: request.collaborationDocVersionId,
            collaborationDocId,
          })
        : documents.get(collaborationDocId);

      if (!documentFragments) {
        missingDocIds.push(collaborationDocId);
        // Distinguish "couldn't read" from "no document": list reads omit
        // the entry, but the viewer needs the sentinel to drive its poll +
        // bounded "content not found" fallback.
        if (onFetchError === 'unavailable') {
          documentContentMap.set(id, { type: 'unavailable' });
        }
        continue;
      }

      documentContentMap.set(id, {
        type: 'json',
        fragments: Object.fromEntries(
          fragmentNames.map((name) => [
            name,
            documentFragments[name] ?? EMPTY_DOCUMENT,
          ]),
        ),
      });
    }

    if (missingDocIds.length > 0) {
      logger.error('Failed to read collaboration documents', {
        missingCount: missingDocIds.length,
        collaborationDocIds: missingDocIds.slice(0, MAX_LOGGED_DOC_IDS),
      });
    }

    const proposalsWithCollabDoc = requests.flatMap((request) =>
      !isOurVersionId(request) && tipTapNames.has(request.collaborationDocId)
        ? [
            {
              id: request.id,
              collaborationDocId: request.collaborationDocId,
              formSchema: request.formSchema,
              collaborationDocVersionId:
                typeof request.collaborationDocVersionId === 'number'
                  ? request.collaborationDocVersionId
                  : undefined,
            },
          ]
        : [],
    );
    await setTipTapDocumentsContent({
      proposalsWithCollabDoc,
      documentContentMap,
      onFetchError,
    });
  }

  return documentContentMap;
}

/** A version of another document counts as missing. */
function getVersionFragments({
  versions,
  versionId,
  collaborationDocId,
}: {
  versions: Map<string, DocumentVersionFragments>;
  versionId: string;
  collaborationDocId: string;
}): TipTapFragmentResponse | undefined {
  const version = versions.get(versionId);
  return version?.documentName === collaborationDocId
    ? version.fragments
    : undefined;
}

function isOurVersionId<
  T extends { collaborationDocVersionId?: number | string },
>(request: T): request is T & { collaborationDocVersionId: string } {
  return typeof request.collaborationDocVersionId === 'string';
}

/** Documents without a row: fetched from TipTap Cloud, as before the move. */
async function setTipTapDocumentsContent({
  proposalsWithCollabDoc,
  documentContentMap,
  onFetchError,
}: {
  proposalsWithCollabDoc: Array<{
    id: string;
    collaborationDocId: string;
    formSchema?: FormJsonSchema | null;
    collaborationDocVersionId?: number;
  }>;
  documentContentMap: Map<string, ProposalDocumentContent>;
  onFetchError: 'omit' | 'unavailable';
}): Promise<void> {
  // Fetch TipTap documents with controlled concurrency
  if (proposalsWithCollabDoc.length > 0) {
    const client = getTipTapClient();

    const results = await pMap(
      proposalsWithCollabDoc,
      async ({
        id,
        collaborationDocId,
        formSchema,
        collaborationDocVersionId,
      }) => {
        const fragmentNames = formSchema
          ? getProposalFragmentNames(formSchema)
          : ['default'];

        try {
          const fragments = await getCachedDocumentFragments({
            client,
            docId: collaborationDocId,
            versionId: collaborationDocVersionId,
            fragmentNames,
          });

          return { id, fragments, failed: false as const };
        } catch (error) {
          logger.error('Failed to fetch TipTap document', {
            collaborationDocId,
            error,
          });
          return { id, fragments: undefined, failed: true as const };
        }
      },
      { concurrency: 10 },
    );

    for (const { id, fragments, failed } of results) {
      if (fragments) {
        documentContentMap.set(id, { type: 'json', fragments });
      } else if (failed && onFetchError === 'unavailable') {
        // Distinguish "couldn't fetch" from "no document": list reads omit
        // the entry, but the viewer needs the sentinel to drive its poll +
        // bounded "content not found" fallback.
        documentContentMap.set(id, { type: 'unavailable' });
      }
    }
  }
}
