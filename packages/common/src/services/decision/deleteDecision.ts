import { db, eq, inArray, or } from '@op/db/client';
import { ProcessStatus, processPhases, profiles } from '@op/db/schema';
import { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { CommonError, ConflictError, NotFoundError } from '../../utils';
import { assertProfileAccess } from '../assert';
import { lockProcessInstanceOrThrow } from './lockProcessInstance';

export const deleteDecision = async ({
  instanceId,
  user,
}: {
  instanceId: string;
  user: User;
}): Promise<void> => {
  const instance = await db.query.processInstances.findFirst({
    where: { id: instanceId },
  });

  if (!instance) {
    throw new NotFoundError('Decision', instanceId);
  }

  if (!instance.profileId) {
    throw new CommonError('Decision profile not found');
  }

  await assertProfileAccess({
    user,
    profileId: instance.profileId,
    permissions: [
      { decisions: permission.DELETE },
      { decisions: permission.ADMIN },
    ],
  });

  // Locked so a launch that lands first is seen: a launched process holds what
  // people did in it, and only a draft is deleted.
  const decisionProfileId = instance.profileId;
  await db.transaction(async (tx) => {
    const locked = await lockProcessInstanceOrThrow({ db: tx, instanceId });
    if (locked.status !== ProcessStatus.DRAFT) {
      throw new ConflictError('Only a draft decision can be deleted');
    }

    // Phase profiles don't cascade from the decision's profile.
    const deletedProfiles = await tx
      .delete(profiles)
      .where(
        or(
          eq(profiles.id, decisionProfileId),
          inArray(
            profiles.id,
            tx
              .select({ id: processPhases.profileId })
              .from(processPhases)
              .where(eq(processPhases.processInstanceId, instanceId)),
          ),
        ),
      )
      .returning({ id: profiles.id });

    if (!deletedProfiles.some(({ id }) => id === decisionProfileId)) {
      throw new CommonError('Failed to delete decision');
    }
  });
};
