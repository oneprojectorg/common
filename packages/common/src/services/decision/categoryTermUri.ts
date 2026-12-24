import slugify from 'slugify';

/**
 * Canonical label → `taxonomyTerms.termUri` slug. This is the single join key
 * between a config category label and its global taxonomy term, so term
 * creation (`ensureProposalTaxonomyTerms`) and every lookup
 * (`getProcessCategories`, rename reconciliation, the test fixtures) MUST
 * derive the slug the same way — otherwise a term can exist but resolve to
 * nothing (e.g. "Café" folds to "cafe" here, but a hand-rolled regex would
 * strip it to "caf"). On its own, with no database import, so the test
 * fixtures can share it without pulling `server-only` into their graph.
 */
export const categoryTermUri = (label: string): string =>
  slugify(label.trim(), { lower: true, strict: true, trim: true });
