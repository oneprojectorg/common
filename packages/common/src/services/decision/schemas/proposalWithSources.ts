import { z } from 'zod';

import { reviewFormJsonSchemaSchema } from './phaseFormSchemas';
import { proposalSchema } from './proposal';
import { proposalReviewSchema } from './reviews';

const sourceReviewSchema = z.object({
  phaseName: z.string(),
  reviewFormSchema: reviewFormJsonSchemaSchema,
  review: proposalReviewSchema,
});

export const proposalWithSourcesSchema = proposalSchema.extend({
  sources: z
    .array(
      z.object({
        proposal: proposalSchema,
        reviews: z.array(sourceReviewSchema).optional(),
      }),
    )
    .optional(),
});

export type ProposalWithSources = z.infer<typeof proposalWithSourcesSchema>;
