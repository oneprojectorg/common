import type { ProposalExportFieldsChoice } from './proposalExportFields';
import type { ProposalExportScope } from './proposals/proposalExportScope';

export type ProposalExportFormat = 'csv' | 'pdf';

/** The most proposals one PDF export prints: the browser lays them all out at once. */
export const PDF_EXPORT_MAX_PROPOSALS = 100;

/**
 * Whether the scope holds more proposals than a PDF prints. With every
 * proposal in scope and the count unknown, it is not over the limit; the
 * server's page then decides.
 */
export function isOverPdfExportLimit({
  proposalScope,
  proposalCount,
}: {
  proposalScope: ProposalExportScope;
  proposalCount?: number;
}): boolean {
  const scopeCount =
    proposalScope.choice === 'selected'
      ? proposalScope.pickedIds.size
      : proposalCount;

  return scopeCount != null && scopeCount > PDF_EXPORT_MAX_PROPOSALS;
}

/** A PDF prints each proposal in full, so only a CSV has fields to choose. */
export function isChoosingProposalExportFields({
  format,
  proposalFieldsChoice,
}: {
  format: ProposalExportFormat;
  proposalFieldsChoice: ProposalExportFieldsChoice;
}): boolean {
  return format === 'csv' && proposalFieldsChoice === 'chosen';
}
