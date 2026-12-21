import {
  type CollabDocument,
  type CollabFragments,
  encodeFragmentsAsUpdate,
  getFragmentsJson,
} from '@op/collab/fragments';
import {
  CollaborationDocumentVersionKind,
  collaborationDocumentVersions,
  collaborationDocuments,
  proposals,
} from '@op/db/schema';
import { db, eq } from '@op/db/test';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

import type { MoneyAmount } from '../../src/money';
import { assembleProposalDataFromFragments } from '../../src/services/decision/assembleProposalData';
import {
  type LocationData,
  parseProposalData,
} from '../../src/services/decision/proposalDataSchema';
import type { FormJsonSchema } from '../../src/services/decision/types';

/**
 * A proposal field as the author enters it: text (title, a dropdown option,
 * short text), a rich ProseMirror doc, the options of a multi-select, a
 * money amount or a location.
 */
export type ProposalFieldValue =
  | string
  | string[]
  | CollabDocument
  | MoneyAmount
  | LocationData;

/**
 * One paragraph of `text`: how the editor stores a value that is not rich
 * text (`useCollaborativeFragment`), and a one-line title or text field.
 */
export function textFragment(text: string): CollabDocument {
  return {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
}

/**
 * The fragments the proposal editor stores for these field values, keyed by
 * field key. With `formSchema`, a key the template does not define throws.
 */
export function getProposalFieldFragments({
  formSchema,
  values,
}: {
  formSchema?: FormJsonSchema;
  values: Record<string, ProposalFieldValue>;
}): CollabFragments {
  if (formSchema) {
    const unknownKeys = Object.keys(values).filter(
      (key) => !formSchema.properties?.[key],
    );
    if (unknownKeys.length > 0) {
      throw new Error(
        `The form schema has no field: ${unknownKeys.join(', ')}`,
      );
    }
  }
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, toFragment(value)]),
  );
}

export type WriteProposalDocumentOptions = {
  proposalId: string;
  /** The proposal's template; `formData` of a version is `{}` without it. */
  formSchema?: FormJsonSchema;
  /** Field values by field key; the document holds only these fragments. */
  values: Record<string, ProposalFieldValue>;
  /**
   * Also save the content as a version of this kind and point the proposal at
   * it (`collaborationDocVersionId`, `formData`), as a submit does. Omit to
   * change only the live document, as an author's later edits do.
   */
  versionKind?: CollaborationDocumentVersionKind;
};

/**
 * Writes field values into the proposal's `collaboration_documents` row as
 * the Hocuspocus service stores them (Yjs state + `fragments_json`).
 * Throws when the proposal or its row does not exist.
 *
 * Test setup only: in production the Hocuspocus service is the only writer
 * of an existing row; the app inserts rows and never updates one.
 */
export async function writeProposalDocument({
  proposalId,
  formSchema,
  values,
  versionKind,
}: WriteProposalDocumentOptions): Promise<{
  documentName: string;
  versionId: string | null;
}> {
  const proposal = await db.query.proposals.findFirst({
    where: { id: proposalId },
    columns: { proposalData: true },
  });
  if (!proposal) {
    throw new Error(`No proposal ${proposalId}`);
  }
  const { collaborationDocId } = parseProposalData(proposal.proposalData);
  if (!collaborationDocId) {
    throw new Error(`Proposal ${proposalId} has no collaboration document`);
  }

  const fragments = getProposalFieldFragments({ formSchema, values });
  const { state, fragmentsJson } = toRow({
    name: collaborationDocId,
    fragments,
  });
  const updated = await db
    .update(collaborationDocuments)
    .set({
      state,
      fragmentsJson,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(collaborationDocuments.name, collaborationDocId))
    .returning({ id: collaborationDocuments.id });
  if (updated.length === 0) {
    throw new Error(
      `Proposal ${proposalId} has no collaboration_documents row ${collaborationDocId}`,
    );
  }

  if (!versionKind) {
    return { documentName: collaborationDocId, versionId: null };
  }
  const { id: versionId } = await createCollaborationDocumentVersion({
    name: collaborationDocId,
    fragments,
    kind: versionKind,
  });
  // Mirrors the jsonb merge a submit makes in the version's transaction.
  const versionData = {
    collaborationDocVersionId: versionId,
    formData: formSchema
      ? assembleProposalDataFromFragments(formSchema, fragments)
      : {},
  };
  await db
    .update(proposals)
    .set({
      proposalData: sql`${proposals.proposalData} || ${JSON.stringify(versionData)}::jsonb`,
    })
    .where(eq(proposals.id, proposalId));
  return { documentName: collaborationDocId, versionId };
}

/**
 * Deletes a document's row, so the document is on TipTap Cloud, like one
 * created before the move. Seed its content with the TipTap fake.
 */
export async function deleteCollaborationDocument({
  name,
}: {
  name: string;
}): Promise<void> {
  await db
    .delete(collaborationDocuments)
    .where(eq(collaborationDocuments.name, name));
}

export type CreateCollaborationDocumentOptions = {
  /** Hocuspocus document name. Omit for a new `proposal-<uuid>`. */
  name?: string;
  /** ProseMirror JSON of each fragment, keyed by fragment name. */
  fragments: CollabFragments;
};

/**
 * Inserts a collaborative document as Hocuspocus stores one: the Yjs state
 * and its fragments as ProseMirror JSON. Throws if the name is taken.
 */
export async function createCollaborationDocument({
  name = `proposal-${randomUUID()}`,
  fragments,
}: CreateCollaborationDocumentOptions): Promise<{ name: string }> {
  await db.insert(collaborationDocuments).values(toRow({ name, fragments }));
  return { name };
}

export type CreateCollaborationDocumentVersionOptions = {
  /** Name of the existing document the version belongs to. */
  name: string;
  /** ProseMirror JSON of each fragment of the version, keyed by fragment name. */
  fragments: CollabFragments;
  /** Defaults to a submit's version. */
  kind?: CollaborationDocumentVersionKind;
};

/**
 * Inserts the document's next version with `fragments`, which may differ from
 * the live document (as after edits made since the version was saved).
 * Point `proposalData.collaborationDocVersionId` at the returned id.
 */
export async function createCollaborationDocumentVersion({
  name,
  fragments,
  kind = CollaborationDocumentVersionKind.SUBMITTED,
}: CreateCollaborationDocumentVersionOptions): Promise<{ id: string }> {
  const [document] = await db
    .select({ id: collaborationDocuments.id })
    .from(collaborationDocuments)
    .where(eq(collaborationDocuments.name, name));
  if (!document) {
    throw new Error(`No collaboration document is named ${name}`);
  }

  const { state, fragmentsJson } = toRow({ name, fragments });
  const [version] = await db
    .insert(collaborationDocumentVersions)
    .values({
      documentId: document.id,
      number: sql`(select coalesce(max(${collaborationDocumentVersions.number}), 0) + 1 from ${collaborationDocumentVersions} where ${collaborationDocumentVersions.documentId} = ${document.id})`,
      kind,
      state,
      fragmentsJson,
    })
    .returning({ id: collaborationDocumentVersions.id });
  if (!version) {
    throw new Error(`Failed to insert a version of ${name}`);
  }
  return { id: version.id };
}

/**
 * Inserts the shared read-only documents that e2e specs name by a fixed id
 * (`test-proposal-view-doc`, `test-proposal-listing-doc`,
 * `test-proposal-listing-doc-alt`). Keeps a row that already exists.
 */
export async function seedSharedCollaborationDocuments(): Promise<void> {
  await db
    .insert(collaborationDocuments)
    .values(
      Object.entries(SHARED_COLLABORATION_DOCUMENTS).map(([name, fragments]) =>
        toRow({ name, fragments }),
      ),
    )
    .onConflictDoNothing({ target: collaborationDocuments.name });
}

function toRow({
  name,
  fragments,
}: Required<CreateCollaborationDocumentOptions>) {
  const state = encodeFragmentsAsUpdate(fragments);
  return { name, state, fragmentsJson: getFragmentsJson(state) };
}

// Each shape mirrors the editor's field component that writes it.
function toFragment(value: ProposalFieldValue): CollabDocument {
  if (typeof value === 'string') {
    // `useCollaborativeFragment` empties the fragment for ''.
    return value ? textFragment(value) : { type: 'doc', content: [] };
  }
  if (Array.isArray(value)) {
    // `CollaborativeMultiSelectField`: the selected option values as JSON.
    return textFragment(JSON.stringify(value));
  }
  if ('type' in value) {
    return value;
  }
  if ('amount' in value) {
    // `CollaborativeBudgetField`.
    return textFragment(
      JSON.stringify({ amount: value.amount, currency: value.currency }),
    );
  }
  // `serializeLocation` in `CollaborativeLocationField`, in its key order.
  return textFragment(
    JSON.stringify({
      lat: value.lat,
      lng: value.lng,
      address: value.address,
      placeId: value.placeId,
      placeLat: value.placeLat,
      placeLng: value.placeLng,
      note: value.note,
    }),
  );
}

const RICH_TEXT_SUMMARY: CollabDocument = {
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
  ],
};

const RICH_TEXT_SUMMARY_WITH_EMBED: CollabDocument = {
  type: 'doc',
  content: [
    ...(RICH_TEXT_SUMMARY.content ?? []),
    {
      type: 'iframely',
      attrs: { src: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
    },
  ],
};

const SHARED_COLLABORATION_DOCUMENTS: Record<string, CollabFragments> = {
  'test-proposal-view-doc': {
    title: textFragment('Community Solar Initiative'),
    budget: textFragment('{"amount":10000,"currency":"EUR"}'),
    category: textFragment('Renewable Energy'),
    priority: textFragment('high'),
    region: textFragment('north'),
    summary: RICH_TEXT_SUMMARY_WITH_EMBED,
  },
  'test-proposal-listing-doc': {
    title: textFragment('Community Garden Project'),
    budget: textFragment('{"amount":8000,"currency":"USD"}'),
    category: textFragment('Environment'),
    summary: RICH_TEXT_SUMMARY,
  },
  'test-proposal-listing-doc-alt': {
    title: textFragment('Youth Mentorship Program'),
    budget: textFragment('{"amount":12500,"currency":"EUR"}'),
    category: textFragment('Education'),
    summary: RICH_TEXT_SUMMARY,
  },
};
