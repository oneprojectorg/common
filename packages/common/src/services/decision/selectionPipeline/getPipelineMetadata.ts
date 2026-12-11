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

/** Only a budget block places proposals; without one, those scored by rank take the pipeline's order. */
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
