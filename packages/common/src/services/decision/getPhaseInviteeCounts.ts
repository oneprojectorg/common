import type { User } from '@op/supabase/lib';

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
  const phases = await Promise.all(
    phaseIds.map(async (phaseId) => ({
      phaseId,
      ...(await assertPhaseInviteeAdmin({ user, phaseId })),
    })),
  );
  const [first] = phases;
  if (!first) {
    throw new ValidationError('Name at least one phase');
  }
  const { decisionProfileId, processInstanceId } = first;
  if (phases.some((phase) => phase.decisionProfileId !== decisionProfileId)) {
    throw new ValidationError('The phases must belong to one decision');
  }

  return {
    // One query per phase: at most the phases of one decision.
    items: await Promise.all(
      phases.map(async ({ phaseId, phaseProfileId, actionBits }) => ({
        phaseId,
        ...(await readPhasePeopleCounts({
          phaseProfileId,
          decisionProfileId,
          actionBits,
        })),
      })),
    ),
    phaseProfileIds: [
      ...new Set(phases.map(({ phaseProfileId }) => phaseProfileId)),
    ],
    decisionProfileId,
    processInstanceId,
  };
};
