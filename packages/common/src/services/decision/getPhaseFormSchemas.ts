import type { User } from '@op/supabase/lib';

import { getInstance } from './getInstance';
import { resolvePhaseProposalTemplate } from './resolveProposalTemplate';
import type { GetPhaseFormSchemasInput } from './schemas/phaseFormSchemas';
import type { ProposalTemplateSchema } from './types';
import { assertInstancePhase } from './utils/instance';

export const getPhaseFormSchemas = async ({
  processInstanceId,
  phaseId,
  type,
  user,
}: GetPhaseFormSchemasInput & { user?: User }): Promise<
  Array<{
    id: string | null;
    name: string | null;
    type: GetPhaseFormSchemasInput['type'];
    schema: ProposalTemplateSchema;
  }>
> => {
  // Whoever can read the instance can read its form schemas.
  const instance = await getInstance({ instanceId: processInstanceId, user });
  assertInstancePhase({ instance, phaseId });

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
