import { type AnyColumn, type SQL, isNull, sql } from '@op/db/client';
import { profileStewards, projects } from '@op/db/schema';

/**
 * A steward link that nobody removed, as a `db.query` filter. A removed link
 * grants nothing and only the History reads it (ADR 0027). The `stewards`
 * relation of `projects` applies the same filter.
 */
export const liveStewardLinkFilter = { deletedAt: { isNull: true } } as const;

/** `liveStewardLinkFilter` as a SQL condition on the table or an alias of it. */
export const isLiveStewardLink = (link: { deletedAt: AnyColumn }): SQL =>
  isNull(link.deletedAt);

/**
 * A steward link made and accepted in the project's own creation transaction,
 * where now() is one time. The read must join `projects`.
 */
export const isCreationStewardLink = (): SQL =>
  sql`(${profileStewards.createdAt}, ${profileStewards.acceptedAt}) is not distinct from (${projects.createdAt}, ${projects.createdAt})`;
