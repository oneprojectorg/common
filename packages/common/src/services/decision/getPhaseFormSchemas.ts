import type { User } from '@op/supabase/lib';

import { getInstance } from './getInstance';
import {
  getFormSchemaRow,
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
  const forms = await Promise.all(
    types.map((formType) => getPhaseForm({ instance, phase, type: formType })),
  );

  return forms.filter((form) => form !== null);
};

/** The form row of the phase's link of `type`, else the fallback for `type` with no id. */
const getPhaseForm = async ({
  instance,
  phase,
  type,
}: {
  instance: Instance;
  phase: PhaseInstanceData;
  type: PhaseFormSchema['type'];
}): Promise<PhaseFormSchema | null> => {
  const formSchemaId = getPhaseFormSchemaId({ phase, type });
  if (formSchemaId !== null) {
    const { name, template } = await getFormSchemaRow(formSchemaId);
    return { id: formSchemaId, name, type, schema: template };
  }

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
