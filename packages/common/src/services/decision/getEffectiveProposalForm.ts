import type { User } from '@op/supabase/lib';

import { getInstance } from './getInstance';
import { resolveEffectiveProposalTemplate } from './resolveProposalTemplate';
import type { GetEffectiveProposalFormInput } from './schemas/phaseFormSchemas';
import type { ProposalTemplateSchema } from './types';
import { assertInstancePhase } from './utils/instance';

export const getEffectiveProposalForm = async ({
  processInstanceId,
  phaseId,
  user,
}: GetEffectiveProposalFormInput & { user?: User }): Promise<{
  id: string | null;
  name: string | null;
  type: 'proposal';
  schema: ProposalTemplateSchema;
} | null> => {
  // Whoever can read the instance can read its form schemas.
  const instance = await getInstance({ instanceId: processInstanceId, user });
  assertInstancePhase({ instance, phaseId });

  const resolved = await resolveEffectiveProposalTemplate({
    instance,
    phaseId,
  });
  if (!resolved) {
    return null;
  }

  return {
    id: resolved.formSchemaId,
    name: resolved.formSchemaName,
    type: 'proposal',
    schema: resolved.template,
  };
};
