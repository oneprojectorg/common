import { db } from '@op/db/client';
import type { User } from '@op/supabase/lib';

import { NotFoundError, ValidationError } from '../../utils';
import { getInstance } from './getInstance';
import { isProposalTemplate } from './readProposalTemplate';
import { resolvePhaseProposalTemplate } from './resolveProposalTemplate';
import type { PhaseInstanceData } from './schemas/instanceData';
import type { GetPhaseFormSchemasInput } from './schemas/phaseFormSchemas';
import type { ProposalTemplateSchema } from './types';
import { getPhaseFormSchemaId } from './utils/getPhaseFormSchemaId';
import { assertInstancePhase } from './utils/instance';
import { getPhaseRubricTemplate } from './utils/phaseTemplates';

type PhaseFormSchema = {
  id: string | null;
  name: string | null;
  type: GetPhaseFormSchemasInput['type'];
  schema: ProposalTemplateSchema;
};

export const getPhaseFormSchemas = async ({
  processInstanceId,
  phaseId,
  type,
  user,
}: GetPhaseFormSchemasInput & { user?: User }): Promise<PhaseFormSchema[]> => {
  // Whoever can read the instance can read its form schemas.
  const instance = await getInstance({ instanceId: processInstanceId, user });
  const phase = assertInstancePhase({ instance, phaseId });

  if (type === 'review') {
    return getPhaseRubricForms({ instance, phase });
  }

  const resolved = await resolvePhaseProposalTemplate({ instance, phaseId });
  if (!resolved) {
    return [];
  }

  return [
    {
      id: resolved.formSchemaId,
      name: resolved.formSchemaName,
      type,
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

  const row = await db.query.formSchemas.findFirst({
    where: { id: formSchemaId },
    columns: { id: true, name: true, schema: true },
  });
  if (!row) {
    throw new NotFoundError('Form schema', formSchemaId);
  }
  // A rubric has the shape of a proposal template.
  if (!isProposalTemplate(row.schema)) {
    throw new ValidationError('Form schema is not a rubric template');
  }

  return [{ id: row.id, name: row.name, type: 'review', schema: row.schema }];
};
