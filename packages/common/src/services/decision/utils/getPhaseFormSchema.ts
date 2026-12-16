import type { FormJsonSchema } from '../types';

const loadedFormSchemaKey = { review: 'reviewFormSchema' } as const;

type PhaseWithLoadedFormSchemas = {
  phaseId: string;
  reviewFormSchema?: FormJsonSchema;
};

/**
 * The form of `type` that the phase loader attached to `phaseId`, else null.
 * The loader attaches no proposal form; that resolves through
 * `resolvePhaseProposalFormSchema`. Client-safe: no server-only imports.
 */
export function getPhaseFormSchema({
  phases,
  phaseId,
  type,
}: {
  phases?: readonly PhaseWithLoadedFormSchemas[];
  phaseId?: string;
  type: keyof typeof loadedFormSchemaKey;
}): FormJsonSchema | null {
  if (phaseId == null) {
    return null;
  }
  const phase = phases?.find((candidate) => candidate.phaseId === phaseId);

  return phase?.[loadedFormSchemaKey[type]] ?? null;
}
