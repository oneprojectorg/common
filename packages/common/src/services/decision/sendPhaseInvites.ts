import type { User } from '@op/supabase/lib';

import { ensureReadOnlyDecisionInvites } from './decisionInvites';
import { assertPhaseInviteeAdmin } from './phaseInvitees';
import { readAddedPhaseInviteeEmails } from './phasePeople';

/**
 * Invites to the decision everyone on the invite list of the phase who has no
 * invite to it yet. A draft decision queues the invites until launch.
 */
export const sendPhaseInvites = async ({
  user,
  phaseId,
}: {
  user: User;
  phaseId: string;
}): Promise<{
  invitedCount: number;
  phaseProfileId: string;
  decisionProfileId: string;
  processInstanceId: string;
}> => {
  const { phaseProfileId, decisionProfileId, processInstanceId } =
    await assertPhaseInviteeAdmin({ user, phaseId });

  const emails = await readAddedPhaseInviteeEmails({
    phaseProfileId,
    decisionProfileId,
  });
  // An invite another call stored in between is skipped, not sent twice.
  const invitedEmails =
    emails.length > 0
      ? await ensureReadOnlyDecisionInvites({ user, decisionProfileId, emails })
      : [];

  return {
    invitedCount: invitedEmails.length,
    phaseProfileId,
    decisionProfileId,
    processInstanceId,
  };
};
