import { OPURLConfig } from '@op/core';
import { permission } from 'access-zones';

import { NotFoundError } from '../../../utils/error';
import { assertProfileAccess } from '../../assert';
import { getCachedInstance } from '../getCachedInstance';

/**
 * Only an admin of the decision issues or lists its external ballots. Gives
 * the decision's instance, as every decision read shares it.
 */
export async function assertExternalBallotBatchAccess({
  authUserId,
  processInstanceId,
}: {
  authUserId: string;
  processInstanceId: string;
}) {
  const instance = await getCachedInstance(processInstanceId);

  if (!instance) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  const { profileId, profile } = instance;

  if (!profileId || !profile) {
    throw new NotFoundError('Decision profile', processInstanceId);
  }

  await assertProfileAccess({
    user: { id: authUserId },
    profileId,
    permissions: [{ decisions: permission.ADMIN }],
  });

  return {
    instance,
    profileId,
    decisionUrl: getExternalBallotDecisionUrl(profile.slug),
  };
}

/**
 * Absolute link to the decision's page: the QR code of every sheet printed
 * for it holds this, and the reader matches a scan's QR code against it.
 */
export const getExternalBallotDecisionUrl = (decisionSlug: string) =>
  `${OPURLConfig('APP').ENV_URL}/decisions/${decisionSlug}`;
