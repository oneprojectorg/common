import { ConflictError } from '../../../utils/error';
import type { PhaseFormSchemaLink } from '../schemas/phaseFormSchemas';

type PhaseWithFormSchemas = {
  formSchemas?: readonly PhaseFormSchemaLink[];
  unlistedProposalFormSchemaIds?: readonly string[];
};

/**
 * The one form of `type` that new data in the phase is created under, or null
 * when the phase has none. Throws when the phase links more than one: no
 * caller can choose between them yet.
 */
export const getPhaseFormSchemaId = ({
  phase,
  type,
}: {
  phase: PhaseWithFormSchemas;
  type: PhaseFormSchemaLink['type'];
}): string | null => {
  const [formSchemaId, ...others] = [
    ...(phase.formSchemas ?? [])
      .filter((link) => link.type === type)
      .map((link) => link.formSchemaId),
    ...(type === 'proposal' ? (phase.unlistedProposalFormSchemaIds ?? []) : []),
  ];
  if (others.length > 0) {
    throw new ConflictError(`A phase has more than one ${type} form`);
  }

  return formSchemaId ?? null;
};

export const findPhaseFormSchemaLink = ({
  phase,
  type,
}: {
  phase: PhaseWithFormSchemas;
  type: PhaseFormSchemaLink['type'];
}): PhaseFormSchemaLink | null => {
  const [link, ...others] = (phase.formSchemas ?? []).filter(
    (candidate) => candidate.type === type,
  );
  if (others.length > 0) {
    throw new ConflictError(`A phase has more than one ${type} form`);
  }

  return link ?? null;
};
