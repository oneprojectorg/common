import type { User } from '@op/supabase/lib';

import { assertPhaseInviteeAdmin, readPhaseInvitees } from './phaseInvitees';
import type { PhaseInvitee } from './schemas/phaseInvitees';

/**
 * The people invited to a phase: the members of the phase's profile, oldest
 * first. Unpaginated, see {@link readPhaseInvitees}.
 */
export const listPhaseInvitees = async ({
  user,
  phaseId,
}: {
  user: User;
  phaseId: string;
}): Promise<{
  items: PhaseInvitee[];
  phaseProfileId: string;
  decisionProfileId: string;
}> => {
  const { phaseProfileId, decisionProfileId } = await assertPhaseInviteeAdmin({
    user,
    phaseId,
  });

  return {
    items: await readPhaseInvitees({ phaseProfileId, decisionProfileId }),
    phaseProfileId,
    decisionProfileId,
  };
};
