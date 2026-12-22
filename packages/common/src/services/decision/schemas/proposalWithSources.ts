import { z } from 'zod';

import { paginated } from '../../../utils/pagination';
import { reviewFormJsonSchemaSchema } from './phaseFormSchemas';
import { proposalSchema } from './proposal';
import { proposalReviewSchema } from './reviews';

const sourceReviewSchema = z.object({
  phaseId: z.string(),
  review: proposalReviewSchema,
});

const reviewPhaseSchema = z.object({
  phaseId: z.string(),
  name: z.string(),
  reviewFormSchema: reviewFormJsonSchemaSchema,
});

const proposalWithSourcesSchema = proposalSchema.extend({
  sources: z
    .array(
      z.object({
        proposal: proposalSchema,
        reviews: z.array(sourceReviewSchema).optional(),
      }),
    )
    .optional(),
});

export const proposalWithSourcesListSchema = paginated(
  proposalWithSourcesSchema,
).extend({
  reviewPhases: z.array(reviewPhaseSchema).optional(),
});

export type ProposalWithSources = z.infer<typeof proposalWithSourcesSchema>;
export type ProposalWithSourcesList = z.infer<
  typeof proposalWithSourcesListSchema
>;
export type ReviewPhase = z.infer<typeof reviewPhaseSchema>;
