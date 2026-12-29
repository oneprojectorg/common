import type { PhaseFormSchemaLink } from '../schemas/phaseFormSchemas';
import type { FormJsonSchema } from '../types';
import { findPhaseFormSchemaLink } from './getPhaseFormSchemaId';

type PhaseWithFormSchemas = {
  phaseId: string;
  formSchemas?: readonly PhaseFormSchemaLink[];
};

/**
 * The form of the `type` link that the phase loader gave `phaseId`, else null.
 * A phase with no proposal link still has a proposal form: resolve that
 * through `resolvePhaseProposalFormSchema`. Client-safe: no server-only imports.
 */
export function getPhaseFormSchema({
  phases,
  phaseId,
  type,
}: {
  phases?: readonly PhaseWithFormSchemas[];
  phaseId?: string;
  type: PhaseFormSchemaLink['type'];
}): FormJsonSchema | null {
  if (phaseId == null) {
    return null;
  }
  const phase = phases?.find((candidate) => candidate.phaseId === phaseId);

  return phase
    ? (findPhaseFormSchemaLink({ phase, type })?.schema ?? null)
    : null;
}
