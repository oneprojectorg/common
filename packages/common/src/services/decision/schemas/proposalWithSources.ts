import { z } from 'zod';

import { reviewFormJsonSchemaSchema } from './phaseFormSchemas';
import { proposalSchema } from './proposal';
import { proposalReviewSchema } from './reviews';

/** A submitted review with the form of the phase it was written in, without the reviewer. */
const sourceReviewSchema = z.object({
  phaseName: z.string(),
  reviewFormSchema: reviewFormJsonSchemaSchema,
  review: proposalReviewSchema,
});

/** A proposal to read in full, with the proposals it was developed from when asked for. */
export const proposalWithSourcesSchema = proposalSchema.extend({
  sources: z
    .array(
      z.object({
        proposal: proposalSchema,
        /** Absent when the reviews were not asked for. */
        reviews: z.array(sourceReviewSchema).optional(),
      }),
    )
    .optional(),
});

export type ProposalWithSources = z.infer<typeof proposalWithSourcesSchema>;
