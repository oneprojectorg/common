import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import {
  assertPhaseInviteeAdmin,
  readPhaseParticipants,
  readPhaseInvitees,
} from './phaseInvitees';
import type { PhaseInvitee } from './schemas/phaseInvitees';

/** The invitees of a phase who are not participants, then its participants. */
export const listPhaseInvitees = async ({
  user,
  phaseId,
}: {
  user: User;
  phaseId: string;
}): Promise<{
  items: PhaseInvitee[];
  /** Everyone on the invite list, also those listed as participants. */
  inviteeCount: number;
  phaseProfileId: string;
  decisionProfileId: string;
  processInstanceId: string;
}> => {
  const { phaseProfileId, decisionProfileId, processInstanceId, permissions } =
    await assertPhaseInviteeAdmin({ user, phaseId });
  const actionBits = (permissions.decisions ?? 0) & ~permission.READ;

  const [invitees, participants] = await Promise.all([
    readPhaseInvitees({ phaseProfileId, decisionProfileId }),
    readPhaseParticipants({ decisionProfileId, actionBits }),
  ]);
  const participating = new Set(
    participants.map(({ email }) => email.toLowerCase()),
  );

  return {
    items: [
      ...invitees.filter(
        ({ email }) => !participating.has(email.toLowerCase()),
      ),
      ...participants,
    ],
    inviteeCount: invitees.length,
    phaseProfileId,
    decisionProfileId,
    processInstanceId,
  };
};
