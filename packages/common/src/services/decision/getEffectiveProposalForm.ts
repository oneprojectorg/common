import type { User } from '@op/supabase/lib';

import { getInstance } from './getInstance';
import {
  resolveEffectiveProposalTemplate,
  resolveInstanceTemplate,
} from './resolveProposalTemplate';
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
  const listedPhaseId = phaseId ?? instance.currentStateId;

  if (!listedPhaseId) {
    const template = await resolveInstanceTemplate(instance);
    return template
      ? { id: null, name: null, type: 'proposal', schema: template }
      : null;
  }

  assertInstancePhase({ instance, phaseId: listedPhaseId });

  const resolved = await resolveEffectiveProposalTemplate({
    instance,
    phaseId: listedPhaseId,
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
