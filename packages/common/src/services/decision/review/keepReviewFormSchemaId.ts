import { sql } from '@op/db/client';
import { proposalReviews } from '@op/db/schema';

/**
 * The stamp a review keeps on a later write: its own, else the phase's
 * current rubric form from the insert values.
 */
export const keepReviewFormSchemaId = sql`coalesce(${proposalReviews.formSchemaId}, excluded.${sql.identifier(proposalReviews.formSchemaId.name)})`;
