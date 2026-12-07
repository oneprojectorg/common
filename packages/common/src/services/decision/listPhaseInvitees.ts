import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import {
  assertPhaseInviteeAdmin,
  readPhaseParticipants,
  readPhaseInvitees,
} from './phaseInvitees';
import type { PhaseInvitee } from './schemas/phaseInvitees';

/** The invitees of a phase, then the participants who are not on its list. */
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

  const [invitees, participants] = await Promise.all([
    readPhaseInvitees({ phaseProfileId, decisionProfileId }),
    readPhaseParticipants({ decisionProfileId, actionBits }),
  ]);
  const invited = new Set(invitees.map(({ email }) => email.toLowerCase()));

  return {
    items: [
      ...invitees,
      ...participants.filter(({ email }) => !invited.has(email.toLowerCase())),
    ],
    phaseProfileId,
    decisionProfileId,
  };
};
