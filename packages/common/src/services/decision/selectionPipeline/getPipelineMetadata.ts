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

/** A number the pipeline stored in metadata; null for anything else. */
export const readNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;
