import { ProposalRelationshipType } from '@op/db/schema';
import { z } from 'zod';

import { list } from '../../../utils/pagination';
import { allProposalsListItemSchema } from './proposal';

export const listContributingProposalsInputSchema = z.object({
  /** The target of every `merged` or `developed` edge listed. */
  proposalId: z.uuid(),
});

export type ListContributingProposalsInput = z.infer<
  typeof listContributingProposalsInputSchema
>;

/**
 * The same row shape as every other card surface, so the app renders these
 * through the shared card mapping that carries the anonymity rules.
 */
export const contributingProposalListSchema = list(
  allProposalsListItemSchema.extend({
    relationshipType: z.enum(ProposalRelationshipType),
  }),
);

export type ContributingProposalList = z.infer<
  typeof contributingProposalListSchema
>;
