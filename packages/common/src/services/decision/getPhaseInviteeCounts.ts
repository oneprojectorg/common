import { db } from '@op/db/client';
import type { User } from '@op/supabase/lib';

import { NotFoundError, ValidationError } from '../../utils';
import { assertDecisionAdmin, toPhaseRowData } from './phaseHelpers';
import { readPhasePeopleCounts } from './phasePeople';
import type { PhaseInviteeCounts } from './schemas/phaseInvitees';
import { getPhaseActionBits } from './utils/phaseInviteePermissions';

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
  const rows = await db.query.processPhases.findMany({
    where: { id: { in: phaseIds } },
    columns: { id: true, profileId: true, processInstanceId: true, data: true },
    with: { processInstance: { columns: { profileId: true } } },
  });
  const phases = phaseIds.map((phaseId) => {
    const phase = rows.find((row) => row.id === phaseId);
    if (!phase) {
      throw new NotFoundError('Phase', phaseId);
    }
    return phase;
  });
  const [first] = phases;
  if (!first) {
    throw new ValidationError('Name at least one phase');
  }

  // Every decision named is asserted before the caller learns they differ.
  const [decisionProfileId, ...otherDecisionProfileIds] = await Promise.all(
    [...new Set(phases.map((phase) => phase.processInstance.profileId))].map(
      (profileId) =>
        assertDecisionAdmin({ user, decisionProfileId: profileId }),
    ),
  );
  if (!decisionProfileId || otherDecisionProfileIds.length > 0) {
    throw new ValidationError('The phases must belong to one decision');
  }

  return {
    // One query per phase: at most the phases of one decision.
    items: await Promise.all(
      phases.map(async (phase) => ({
        phaseId: phase.id,
        ...(await readPhasePeopleCounts({
          phaseProfileId: phase.profileId,
          decisionProfileId,
          actionBits: getPhaseActionBits(toPhaseRowData(phase.data)),
        })),
      })),
    ),
    phaseProfileIds: phases.map((phase) => phase.profileId),
    decisionProfileId,
    processInstanceId: first.processInstanceId,
  };
};
