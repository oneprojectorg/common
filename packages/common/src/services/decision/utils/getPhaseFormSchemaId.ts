import type { SchemaRef } from '../../../schemaMapping';
import { ConflictError } from '../../../utils/error';
import type { PhaseInstanceData } from '../schemas/instanceData';

/**
 * The one form of `type` that new data in the phase is created under, or null
 * when the phase has none. Throws when the phase links more than one: no
 * caller can choose between them yet.
 */
export const getPhaseFormSchemaId = ({
  phase,
  type,
}: {
  phase: Pick<PhaseInstanceData, 'formSchemas'>;
  type: SchemaRef['type'];
}): string | null => {
  const [formSchema, ...others] = (phase.formSchemas ?? []).filter(
    (link) => link.type === type,
  );
  if (others.length > 0) {
    throw new ConflictError(`A phase has more than one ${type} form`);
  }

  return formSchema?.id ?? null;
};
