import { db } from '@op/db/client';
import { permission } from 'access-zones';

import { UnauthorizedError } from '../../utils';
import type { AccessUser } from '../access';
import { assertDecisionViewAccess } from './assertDecisionViewAccess';

/**
 * Throws unless the user can view the decision whose profile is `profileId`,
 * as `getInstance` decides it.
 */
export async function assertDecisionProfileReadAccess({
  user,
  profileId,
}: {
  user: AccessUser;
  profileId: string;
}): Promise<void> {
  const instance = await db.query.processInstances.findFirst({
    where: { profileId },
    columns: {
      profileId: true,
      ownerProfileId: true,
      status: true,
      instanceData: true,
    },
  });

  if (!instance) {
    throw new UnauthorizedError("You don't have access to do this");
  }

  await assertDecisionViewAccess({
    user,
    instance,
    orgFallbackPermissions: { decisions: permission.READ },
  });
}
