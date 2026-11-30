/**
 * When a decision counts as completed. Client-safe: no server-only imports.
 */
import type { PhaseInstanceData } from '../schemas/instanceData';

type CompletionPhase = Pick<PhaseInstanceData, 'phaseId' | 'endDate'>;

/**
 * True when the decision sits in its last phase and that phase's end date has
 * passed. Position and date are both required, so a decision stuck in an
 * earlier phase (a held approval, a manual advancement never clicked) stays
 * active however old its schedule is, and a last phase with no end date never
 * completes on its own. Dates compare the way transition scheduling does: a
 * date-only end date means midnight UTC.
 */
export function isDecisionComplete({
  phases,
  currentStateId,
  now,
}: {
  phases: readonly CompletionPhase[];
  currentStateId: string | null | undefined;
  now: string;
}): boolean {
  const lastPhase = phases.at(-1);
  if (!lastPhase?.endDate || !currentStateId) {
    return false;
  }
  if (currentStateId !== lastPhase.phaseId) {
    return false;
  }

  const endsAt = Date.parse(lastPhase.endDate);
  return !Number.isNaN(endsAt) && endsAt <= Date.parse(now);
}
