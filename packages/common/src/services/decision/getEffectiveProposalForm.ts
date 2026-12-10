import type { User } from '@op/supabase/lib';

import { getInstance } from './getInstance';
import { resolveEffectiveProposalTemplate } from './resolveProposalTemplate';
import type { InstancePhaseRef } from './schemas/instance';
import type { ProposalTemplateSchema } from './types';

export const getEffectiveProposalForm = async ({
  processInstanceId,
  phaseId,
  user,
}: InstancePhaseRef & { user?: User }): Promise<{
  id: string | null;
  name: string | null;
  type: 'proposal';
  schema: ProposalTemplateSchema;
} | null> => {
  const instance = await getInstance({ instanceId: processInstanceId, user });
  // No phase check: old-format instances store no `phaseId` and some current phases are not configured,
  // so an unknown phase gets the instance template instead of a rejection.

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
