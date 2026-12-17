import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { CommonError, UnauthorizedError } from '../../../utils';
import { assertProfileAccess, assertUserByAuthId } from '../../assert';
import { getInstance } from '../getInstance';
import { decisionPermission } from '../permissions';
import { assertInstancePhase } from '../utils/instance';

/**
 * Asserts that `user` can read their own review queue in `phaseId`, and
 * returns the instance and the reviewer's profile id.
 */
export async function assertReviewerQueueAccess({
  processInstanceId,
  phaseId,
  user,
}: {
  processInstanceId: string;
  phaseId: string;
  user: User;
}) {
  const [instance, dbUser] = await Promise.all([
    getInstance({ instanceId: processInstanceId, user }),
    assertUserByAuthId(user.id),
  ]);

  const reviewerProfileId = dbUser.profileId;
  if (!reviewerProfileId) {
    throw new UnauthorizedError('User must have an active profile');
  }

  if (!instance.profileId) {
    throw new CommonError(
      'Decision instance does not have an associated profile',
    );
  }

  // No org fallback by design: that pattern is being retired.
  await assertProfileAccess({
    user,
    profileId: instance.profileId,
    permissions: [
      { decisions: decisionPermission.REVIEW },
      { decisions: permission.ADMIN },
    ],
  });

  assertInstancePhase({ instance, phaseId });

  return { instance, reviewerProfileId };
}
