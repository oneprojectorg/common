import type { User } from '@op/supabase/lib';

import { getInstance } from './getInstance';
import {
  getFormSchemaRow,
  resolvePhaseProposalTemplate,
} from './resolveProposalTemplate';
import type { PhaseInstanceData } from './schemas/instanceData';
import type {
  GetPhaseFormSchemasInput,
  PhaseFormSchema,
} from './schemas/phaseFormSchemas';
import { getPhaseFormSchemaId } from './utils/getPhaseFormSchemaId';
import { assertInstancePhase } from './utils/instance';
import { getPhaseRubricTemplate } from './utils/phaseTemplates';

export const getPhaseFormSchemas = async ({
  processInstanceId,
  phaseId,
  type,
  user,
}: GetPhaseFormSchemasInput & { user?: User }): Promise<PhaseFormSchema[]> => {
  // Whoever can read the instance can read its form schemas.
  const instance = await getInstance({ instanceId: processInstanceId, user });
  const phase = assertInstancePhase({ instance, phaseId });

  const [proposalForms, rubricForms] = await Promise.all([
    type === 'review' ? [] : getPhaseProposalForms({ instance, phaseId }),
    type === 'proposal' ? [] : getPhaseRubricForms({ instance, phase }),
  ]);

  return [...proposalForms, ...rubricForms];
};

const getPhaseProposalForms = async ({
  instance,
  phaseId,
}: {
  instance: Awaited<ReturnType<typeof getInstance>>;
  phaseId: string;
}): Promise<PhaseFormSchema[]> => {
  const resolved = await resolvePhaseProposalTemplate({ instance, phaseId });
  if (!resolved) {
    return [];
  }

  return [
    {
      id: resolved.formSchemaId,
      name: resolved.formSchemaName,
      type: 'proposal',
      schema: resolved.template,
    },
  ];
};

/** The phase's rubric form row, else the rubric the phase is reviewed against, with no id. */
const getPhaseRubricForms = async ({
  instance,
  phase,
}: {
  instance: Awaited<ReturnType<typeof getInstance>>;
  phase: PhaseInstanceData;
}): Promise<PhaseFormSchema[]> => {
  const formSchemaId = getPhaseFormSchemaId({ phase, type: 'review' });
  if (formSchemaId === null) {
    const rubric = getPhaseRubricTemplate(
      {
        rubricTemplate: instance.instanceData.rubricTemplate,
        phases: instance.phases,
      },
      phase.phaseId,
    );
    return rubric
      ? [{ id: null, name: null, type: 'review', schema: rubric }]
      : [];
  }

  // A rubric has the shape of a proposal template.
  const { name, template } = await getFormSchemaRow(formSchemaId);

  return [{ id: formSchemaId, name, type: 'review', schema: template }];
};
