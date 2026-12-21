import { jsonb, pgTable, text } from 'drizzle-orm/pg-core';

import { autoId, bytea, serviceRolePolicies, timestamps } from '../../helpers';

/** Yjs state of each collaborative document. The app may insert a new row; only the Hocuspocus server updates one. */
export const collaborationDocuments = pgTable(
  'collaboration_documents',
  {
    id: autoId().primaryKey(),
    /** Hocuspocus document name, the same value as `proposal_data.collaborationDocId`. */
    name: text().notNull().unique(),
    /** `Y.encodeStateAsUpdate` of the document. */
    state: bytea().notNull(),
    /** Each top-level fragment as ProseMirror JSON, keyed by fragment name. */
    fragmentsJson: jsonb().notNull(),
    ...timestamps,
  },
  () => [...serviceRolePolicies],
);

export type CollaborationDocument = typeof collaborationDocuments.$inferSelect;
