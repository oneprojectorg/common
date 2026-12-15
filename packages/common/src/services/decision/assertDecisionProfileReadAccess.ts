import { permission } from 'access-zones';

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
  await assertDecisionViewAccess({
    user,
    instance: { profileId },
    orgFallbackPermissions: { decisions: permission.READ },
  });
}
