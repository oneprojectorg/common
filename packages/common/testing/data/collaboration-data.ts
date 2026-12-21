import { getFragmentsJson } from '@op/collab/fragments';
import {
  type TipTapDocument,
  type TipTapFragmentResponse,
  encodeFragmentsAsUpdate,
  textFragment,
} from '@op/collab/testing';
import {
  CollaborationDocumentVersionKind,
  collaborationDocumentVersions,
  collaborationDocuments,
} from '@op/db/schema';
import { db, eq } from '@op/db/test';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

export type CreateCollaborationDocumentOptions = {
  /** Hocuspocus document name. Omit for a new `proposal-<uuid>`. */
  name?: string;
  /** ProseMirror JSON of each fragment, keyed by fragment name. */
  fragments: TipTapFragmentResponse;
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
  fragments: TipTapFragmentResponse;
};

/**
 * Inserts the document's next version with `fragments`, which may differ from
 * the live document (as after edits made since the version was saved).
 * Point `proposalData.collaborationDocVersionId` at the returned id.
 */
export async function createCollaborationDocumentVersion({
  name,
  fragments,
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
      kind: CollaborationDocumentVersionKind.SUBMITTED,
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

const RICH_TEXT_SUMMARY: TipTapDocument = {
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

const RICH_TEXT_SUMMARY_WITH_EMBED: TipTapDocument = {
  type: 'doc',
  content: [
    ...(RICH_TEXT_SUMMARY.content ?? []),
    {
      type: 'iframely',
      attrs: { src: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
    },
  ],
};

const SHARED_COLLABORATION_DOCUMENTS: Record<string, TipTapFragmentResponse> = {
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
