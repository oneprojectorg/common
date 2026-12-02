import { z } from 'zod';

// A rubric field a proposal export adds as a column. Without `phaseId` the key
// matches the rubric of every phase that has it.
const proposalExportReviewFieldSchema = z.object({
  key: z.string().min(1).max(200),
  phaseId: z.string().min(1).max(200).optional(),
});

// Absent: every rubric field. Empty: no review columns.
export const proposalExportReviewFieldsSchema = z
  .array(proposalExportReviewFieldSchema)
  .max(50)
  .optional();

export type ProposalExportReviewField = z.infer<
  typeof proposalExportReviewFieldSchema
>;
