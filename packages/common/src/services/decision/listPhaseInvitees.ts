import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import {
  assertPhaseInviteeAdmin,
  readDecisionMembersWithAction,
  readPhaseInvitees,
} from './phaseInvitees';
import type { PhaseInvitee } from './schemas/phaseInvitees';

/**
 * The people who may take part in a phase: its invitees, then the members of
 * the decision who may through what they hold on the decision.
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
  const { phaseProfileId, decisionProfileId, permissions } =
    await assertPhaseInviteeAdmin({ user, phaseId });
  const actionBits = (permissions.decisions ?? 0) & ~permission.READ;

  const [invitees, members] = await Promise.all([
    readPhaseInvitees({ phaseProfileId, decisionProfileId }),
    readDecisionMembersWithAction({ decisionProfileId, actionBits }),
  ]);
  // A person on the invite list is listed once, as an invitee.
  const invited = new Set(invitees.map(({ email }) => email.toLowerCase()));

  return {
    items: [
      ...invitees,
      ...members.filter(({ email }) => !invited.has(email.toLowerCase())),
    ],
    phaseProfileId,
    decisionProfileId,
  };
};
