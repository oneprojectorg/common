import type { User } from '@op/supabase/lib';

import { NotFoundError } from '../../utils';
import { getInstance } from './getInstance';
import {
  getFormSchemaRows,
  resolveLegacyInstanceFormSchema,
} from './resolveProposalFormSchema';
import type {
  GetPhaseFormSchemasInput,
  PhaseFormSchema,
} from './schemas/phaseFormSchemas';
import { getPhaseFormSchemaId } from './utils/getPhaseFormSchemaId';
import { assertInstancePhase } from './utils/instance';

type Instance = Awaited<ReturnType<typeof getInstance>>;

export const getPhaseFormSchemas = async ({
  processInstanceId,
  phaseId,
  type,
  user,
}: GetPhaseFormSchemasInput & { user?: User }): Promise<PhaseFormSchema[]> => {
  // Whoever can read the instance can read its form schemas.
  const instance = await getInstance({ instanceId: processInstanceId, user });
  const phase = assertInstancePhase({ instance, phaseId });

  const types: PhaseFormSchema['type'][] = type
    ? [type]
    : ['proposal', 'review'];
  const links = types.map((formType) => ({
    type: formType,
    formSchemaId: getPhaseFormSchemaId({ phase, type: formType }),
  }));
  const rows = await getFormSchemaRows(
    links.flatMap(({ formSchemaId }) =>
      formSchemaId === null ? [] : [formSchemaId],
    ),
  );

  const forms = await Promise.all(
    links.map(async ({ type: formType, formSchemaId }) => {
      if (formSchemaId === null) {
        return getUnlinkedPhaseForm({ instance, type: formType });
      }
      const row = rows.get(formSchemaId);
      if (!row) {
        throw new NotFoundError('Form schema', formSchemaId);
      }
      return {
        id: formSchemaId,
        name: row.name,
        type: formType,
        schema: row.schema,
      };
    }),
  );

  return forms.filter((form) => form !== null);
};

/** The fallback form of a phase with no link of `type`, with no id. A rubric has no fallback. */
const getUnlinkedPhaseForm = async ({
  instance,
  type,
}: {
  instance: Instance;
  type: PhaseFormSchema['type'];
}): Promise<PhaseFormSchema | null> => {
  if (type === 'review') {
    return null;
  }
  const schema = await resolveLegacyInstanceFormSchema(instance);

  return schema ? { id: null, name: null, type, schema } : null;
};
