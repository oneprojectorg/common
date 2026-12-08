import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { ValidationError } from '../../utils';
import { assertPhaseInviteeAdmin } from './phaseInvitees';
import { readPhasePeopleCounts } from './phasePeople';
import type { PhaseInviteeCounts } from './schemas/phaseInvitees';

/** How many people each phase lists, counted in SQL. The phases belong to one decision. */
export const getPhaseInviteeCounts = async ({
  user,
  phaseIds,
}: {
  user: User;
  phaseIds: string[];
}): Promise<{
  /** One per phase id asked for, in that order. */
  items: PhaseInviteeCounts[];
  phaseProfileIds: string[];
  decisionProfileId: string;
  processInstanceId: string;
}> => {
  const uniquePhaseIds = [...new Set(phaseIds)];
  const phases = await Promise.all(
    uniquePhaseIds.map((phaseId) => assertPhaseInviteeAdmin({ user, phaseId })),
  );
  const [first] = phases;
  if (!first) {
    throw new ValidationError('Name at least one phase');
  }
  const { decisionProfileId, processInstanceId } = first;
  if (phases.some((phase) => phase.decisionProfileId !== decisionProfileId)) {
    throw new ValidationError('The phases must belong to one decision');
  }

  // One query per phase: at most the phases of one decision.
  const counts = await Promise.all(
    phases.map(({ phaseProfileId, permissions }) =>
      readPhasePeopleCounts({
        phaseProfileId,
        decisionProfileId,
        actionBits: (permissions.decisions ?? 0) & ~permission.READ,
      }),
    ),
  );
  const countsByPhaseId = new Map(
    uniquePhaseIds.map((phaseId, index) => [phaseId, counts[index]]),
  );

  return {
    items: phaseIds.flatMap((phaseId) => {
      const phaseCounts = countsByPhaseId.get(phaseId);
      return phaseCounts ? [{ phaseId, ...phaseCounts }] : [];
    }),
    phaseProfileIds: phases.map(({ phaseProfileId }) => phaseProfileId),
    decisionProfileId,
    processInstanceId,
  };
};
