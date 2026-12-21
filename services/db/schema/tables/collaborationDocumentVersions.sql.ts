import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import {
  autoId,
  bytea,
  enumToPgEnum,
  serviceRolePolicies,
} from '../../helpers';
import { collaborationDocuments } from './collaborationDocuments.sql';
import { profiles } from './profiles.sql';

/** The proposal action that made a version. */
export enum CollaborationDocumentVersionKind {
  SUBMITTED = 'submitted',
  UPDATED = 'updated',
  RESUBMITTED = 'resubmitted',
}

export const collaborationDocumentVersionKindEnum = pgEnum(
  'collaboration_document_version_kind',
  enumToPgEnum(CollaborationDocumentVersionKind),
);

/** Frozen copies of a collaborative document. The app inserts rows; no one updates them. */
export const collaborationDocumentVersions = pgTable(
  'collaboration_document_versions',
  {
    id: autoId().primaryKey(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => collaborationDocuments.id, {
        onUpdate: 'cascade',
        onDelete: 'cascade',
      }),
    /** Counts up from 1 per document. */
    number: integer('number').notNull(),
    kind: collaborationDocumentVersionKindEnum('kind').notNull(),
    /** Copy of the document's `state` when the version was made. */
    state: bytea('state').notNull(),
    /** Copy of the document's `fragments_json` when the version was made. */
    fragmentsJson: jsonb('fragments_json').notNull(),
    // Set null, not cascade: a proposal can still point at the version.
    createdByProfileId: uuid('created_by_profile_id').references(
      () => profiles.id,
      {
        onUpdate: 'cascade',
        onDelete: 'set null',
      },
    ),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'string',
    })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    ...serviceRolePolicies,
    unique().on(table.documentId, table.number),
    index()
      .on(table.createdByProfileId)
      .where(sql`${table.createdByProfileId} IS NOT NULL`),
  ],
);

export type CollaborationDocumentVersion =
  typeof collaborationDocumentVersions.$inferSelect;
