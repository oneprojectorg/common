import { z } from 'zod';

// A rubric field a proposal export adds as a column. Without `phaseId` the key
// matches the rubric of every phase that has it.
const proposalExportReviewFieldSchema = z.object({
  key: z.string().min(1).max(200),
  phaseId: z.string().min(1).max(200).optional(),
});

// Absent: every rubric field, for the phases with a submitted review. Present:
// a column per matched field, even without a submitted review. Empty: no review
// columns.
export const proposalExportReviewFieldsSchema = z
  .array(proposalExportReviewFieldSchema)
  .max(50)
  .optional();

// Absent or false: one row per proposal. True: one row per submitted review.
export const proposalExportIncludeReviewsSchema = z.boolean().optional();

// Absent or false: no source columns. True: the sources of a developed proposal
// as rows, with their own columns.
export const proposalExportIncludeSourcesSchema = z.boolean().optional();

// Keys from `getProposalExportFields`, for the proposal's own columns or for the
// source columns. Absent: every column. Present: the listed columns, plus
// Proposal ID and Title; an unknown key is ignored.
export const proposalExportFieldKeysSchema = z
  .array(z.string().min(1).max(200))
  .max(200)
  .optional();

export type ProposalExportReviewField = z.infer<
  typeof proposalExportReviewFieldSchema
>;
