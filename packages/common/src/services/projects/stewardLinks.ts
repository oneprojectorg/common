import { type AnyColumn, type SQL, isNull } from '@op/db/client';

/**
 * A steward link that nobody removed, as a `db.query` filter. A removed link
 * grants nothing and only the History reads it (ADR 0027). The `stewards`
 * relation of `projects` applies the same filter.
 */
export const liveStewardLinkFilter = { deletedAt: { isNull: true } } as const;

/** `liveStewardLinkFilter` as a SQL condition on the table or an alias of it. */
export const isLiveStewardLink = (link: { deletedAt: AnyColumn }): SQL =>
  isNull(link.deletedAt);
