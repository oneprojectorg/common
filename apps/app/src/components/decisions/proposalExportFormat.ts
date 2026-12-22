import type { ProposalExportFieldsChoice } from './proposalExportFields';
import type { ProposalExportScope } from './proposals/proposalExportScope';

export type ProposalExportFormat = 'csv' | 'pdf';

export const PDF_EXPORT_MAX_PROPOSALS = 100;

/** An unknown count is not over the limit; the server's page then decides. */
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

export function isChoosingProposalExportFields({
  format,
  proposalFieldsChoice,
}: {
  format: ProposalExportFormat;
  proposalFieldsChoice: ProposalExportFieldsChoice;
}): boolean {
  return format === 'csv' && proposalFieldsChoice === 'chosen';
}
