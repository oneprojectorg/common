import type { Proposal } from '@op/db/schema';

export function getPipelineMetadata(
  proposal: Proposal,
): Record<string, unknown> {
  if (!('metadata' in proposal)) {
    return {};
  }

  const { metadata } = proposal;
  const isObject =
    metadata !== null &&
    typeof metadata === 'object' &&
    !Array.isArray(metadata);

  return isObject ? { ...metadata } : {};
}

/**
 * What a transition keeps for each proposal the pipeline selected. A budget
 * block places what it walks. Without one, proposals scored by rank take their
 * place from the pipeline's order, so the results follow the points.
 */
export function getSelectionMetadata({
  selected,
  isPlacedByBudget,
}: {
  selected: Proposal[];
  isPlacedByBudget: boolean;
}): Map<string, Record<string, unknown>> {
  return new Map(
    selected.map((proposal, index) => {
      const metadata = getPipelineMetadata(proposal);
      const isPlacedByRank =
        !isPlacedByBudget && readNumber(metadata.rankPoints) !== null;

      return [
        proposal.id,
        isPlacedByRank ? { ...metadata, position: index + 1 } : metadata,
      ];
    }),
  );
}

/** A number the pipeline stored in metadata; null for anything else. */
export const readNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;
