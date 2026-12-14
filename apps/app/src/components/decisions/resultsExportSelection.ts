import {
  type PhaseExportSelection,
  getPhaseExportInput,
} from './phaseExportSelection';
import type { ExportProposalsRunInput } from './useExportProposalsRun';

// The listed ids replace the phase set, so the file holds only the results.
export function getResultsExportInput({
  selection,
  selectedProposalIds,
}: {
  selection: PhaseExportSelection;
  selectedProposalIds: readonly string[];
}): ExportProposalsRunInput {
  return {
    ...getPhaseExportInput({ selection }),
    proposalIds: [...selectedProposalIds],
  };
}
