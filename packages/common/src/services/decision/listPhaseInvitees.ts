import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import type { Paginated } from '../../utils/pagination';
import { assertPhaseInviteeAdmin } from './phaseInvitees';
import { readPhasePeoplePage } from './phasePeople';
import type { PhaseInvitee } from './schemas/phaseInvitees';

/** One page: the invitees of a phase who are not participants, then its participants. */
export const listPhaseInvitees = async ({
  user,
  phaseId,
  status,
  cursor,
  limit,
}: {
  user: User;
  phaseId: string;
  status?: PhaseInvitee['status'];
  cursor?: string | null;
  limit: number;
}): Promise<
  Paginated<PhaseInvitee> & {
    phaseProfileId: string;
    decisionProfileId: string;
    processInstanceId: string;
  }
> => {
  const { phaseProfileId, decisionProfileId, processInstanceId, permissions } =
    await assertPhaseInviteeAdmin({ user, phaseId });

  const page = await readPhasePeoplePage({
    phaseProfileId,
    decisionProfileId,
    actionBits: (permissions.decisions ?? 0) & ~permission.READ,
    status,
    cursor,
    limit,
  });

  return { ...page, phaseProfileId, decisionProfileId, processInstanceId };
};
