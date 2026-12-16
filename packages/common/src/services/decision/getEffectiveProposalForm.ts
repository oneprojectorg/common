import type { User } from '@op/supabase/lib';

import { getInstance } from './getInstance';
import { resolveEffectiveProposalFormSchema } from './resolveProposalFormSchema';
import type { InstancePhaseRef } from './schemas/instance';
import type { FormJsonSchema } from './types';

export const getEffectiveProposalForm = async ({
  processInstanceId,
  phaseId,
  user,
}: InstancePhaseRef & { user?: User }): Promise<{
  id: string | null;
  name: string | null;
  type: 'proposal';
  schema: FormJsonSchema;
} | null> => {
  const instance = await getInstance({ instanceId: processInstanceId, user });
  // No phase check: old-format instances store no `phaseId` and some current phases are not configured,
  // so an unknown phase gets the instance template instead of a rejection.

  const resolved = await resolveEffectiveProposalFormSchema({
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
    schema: resolved.schema,
  };
};
