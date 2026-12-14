import { proposalExportProposalIdsSchema } from '@op/common/client';

import {
  type PhaseExportSelection,
  getPhaseExportInput,
} from './phaseExportSelection';
import type { ExportProposalsRunInput } from './useExportProposalsRun';

// The listed ids replace the phase set, so the file holds exactly them.
export function getProposalIdsExportInput({
  selection,
  proposalIds,
}: {
  selection: PhaseExportSelection;
  proposalIds: readonly string[];
}): ExportProposalsRunInput {
  return {
    ...getPhaseExportInput({ selection }),
    proposalIds: [...proposalIds],
  };
}

/** False while the ids load, and for a list the export endpoint rejects: empty or over its row limit. */
export function canExportProposalIds(proposalIds?: readonly string[]) {
  return (
    proposalIds !== undefined &&
    proposalExportProposalIdsSchema.safeParse(proposalIds).success
  );
}
