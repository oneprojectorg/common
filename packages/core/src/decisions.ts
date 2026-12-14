import { z } from 'zod';

/**
 * Why an admin rejected a proposal. Declaration order is the order the reject
 * dialog offers them in. No pg enum behind it: neither the reason nor the note
 * is persisted yet — both exist to be delivered in the rejection email.
 *
 * Lives here because three packages need the same values and none of them can
 * depend on the others: `@op/common` owns the mutation and the dialog copy,
 * `@op/events` validates the notification payload, and `@op/emails` renders the
 * reader-facing label. `@op/core` is the only package all three already depend
 * on. Kept in its own module rather than `config.ts` so importing it never
 * pulls `p-queue` and the tailwind palette along with it.
 */
export enum RejectionReason {
  INELIGIBLE = 'ineligible',
  DUPLICATE = 'duplicate',
  OFF_TOPIC = 'off-topic',
  INFEASIBLE = 'infeasible',
}

/**
 * Hard ceiling on the rows one export may contain.
 *
 * Not a bound on process memory. The binding constraint is that the generated
 * CSV crosses an Inngest step boundary on its way to `upload-to-storage`, so
 * Inngest serializes it into function state; this bounds that payload. Raising
 * it means moving CSV generation and upload into one step and appending per
 * page, so no complete copy is ever held.
 *
 * Reaching it is never silent. `listProposalsForExport` logs a warning and
 * returns `truncated: true`, which travels through the export record to the
 * admin's download so the person holding the file learns it is short. A
 * plausible-but-incomplete CSV is worse than a failed export.
 */
export const EXPORT_MAX_ROWS = 5_000;

// The proposals an export covers: `process`, the "All proposals" set an admin
// sees; `phase`, the non-draft proposals of one phase; `proposals`, listed ids
// from any phase. In `@op/core` so the API input and export event share it.
export const proposalExportScopeSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('process') }),
  z.object({
    type: z.literal('phase'),
    phaseId: z.string().min(1).max(200),
  }),
  z.object({
    type: z.literal('proposals'),
    proposalIds: z.array(z.uuid()).min(1).max(EXPORT_MAX_ROWS),
  }),
]);

export type ProposalExportScope = z.infer<typeof proposalExportScopeSchema>;
