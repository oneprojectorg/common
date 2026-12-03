import type { User } from '@op/supabase/lib';

import { getInstance } from './getInstance';
import { resolvePhaseProposalTemplate } from './resolveProposalTemplate';
import type { ProposalTemplateSchema } from './types';

/** The proposal template of a phase. Absent `phaseId`: the current phase. */
export const getInstancePhaseProposalTemplate = async ({
  processInstanceId,
  phaseId,
  user,
}: {
  processInstanceId: string;
  phaseId?: string;
  user: User | undefined;
}): Promise<ProposalTemplateSchema | null> => {
  // Whoever can read the instance can read its templates.
  const instance = await getInstance({ instanceId: processInstanceId, user });

  return resolvePhaseProposalTemplate({
    instance,
    phaseId: phaseId ?? instance.currentStateId ?? undefined,
  });
};
