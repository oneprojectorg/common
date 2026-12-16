import type { User } from '@op/supabase/lib';

import { NotFoundError } from '../../utils';
import { getInstance } from './getInstance';
import {
  getFormSchemaRows,
  resolveInstanceTemplate,
} from './resolveProposalTemplate';
import type { PhaseInstanceData } from './schemas/instanceData';
import type {
  GetPhaseFormSchemasInput,
  PhaseFormSchema,
} from './schemas/phaseFormSchemas';
import type { ProposalTemplateSchema, RubricTemplateSchema } from './types';
import { getPhaseFormSchemaId } from './utils/getPhaseFormSchemaId';
import { assertInstancePhase } from './utils/instance';
import { getPhaseRubricTemplate } from './utils/phaseTemplates';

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
        return getUnlinkedPhaseForm({ instance, phase, type: formType });
      }
      const row = rows.get(formSchemaId);
      if (!row) {
        throw new NotFoundError('Form schema', formSchemaId);
      }
      return {
        id: formSchemaId,
        name: row.name,
        type: formType,
        schema: row.template,
      };
    }),
  );

  return forms.filter((form) => form !== null);
};

/** The fallback form of a phase with no link of `type`, with no id. */
const getUnlinkedPhaseForm = async ({
  instance,
  phase,
  type,
}: {
  instance: Instance;
  phase: PhaseInstanceData;
  type: PhaseFormSchema['type'];
}): Promise<PhaseFormSchema | null> => {
  const schema =
    type === 'proposal'
      ? await getProposalFormFallback({ instance, phase })
      : getReviewFormFallback({ instance, phase });

  return schema ? { id: null, name: null, type, schema } : null;
};

const getProposalFormFallback = async ({
  instance,
  phase,
}: {
  instance: Instance;
  phase: PhaseInstanceData;
}): Promise<ProposalTemplateSchema | null> =>
  phase.proposalTemplate ?? (await resolveInstanceTemplate(instance));

const getReviewFormFallback = ({
  instance,
  phase,
}: {
  instance: Instance;
  phase: PhaseInstanceData;
}): RubricTemplateSchema | null =>
  getPhaseRubricTemplate(
    {
      rubricTemplate: instance.instanceData.rubricTemplate,
      phases: instance.phases,
    },
    phase.phaseId,
  );
