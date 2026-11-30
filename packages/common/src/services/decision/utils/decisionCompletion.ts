import type { PhaseInstanceData } from '../schemas/instanceData';

type CompletionPhase = Pick<PhaseInstanceData, 'phaseId' | 'endDate'>;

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
