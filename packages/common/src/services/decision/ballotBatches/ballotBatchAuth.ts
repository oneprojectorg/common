import { OPURLConfig } from '@op/core';
import { db } from '@op/db/client';
import { permission } from 'access-zones';

import { NotFoundError } from '../../../utils/error';
import { assetPublicUrl } from '../../../utils/storage';
import { assertProfileAccess } from '../../assert';

export interface BallotBatchDecision {
  instance: {
    id: string;
    instanceData: unknown;
    currentStateId: string | null;
    processId: string | null;
    nextBallotSheetNumber: number;
  };
  profileId: string;
  decisionName: string;
  /** Absolute link to the decision's page; the code on a sheet holds it. */
  decisionUrl: string;
  /** The avatar of the profile that owns the decision. */
  logoUrl: string | null;
}

/** Only an admin of the decision prints, lists or voids its paper ballots. */
export async function assertBallotBatchAccess({
  authUserId,
  processInstanceId,
}: {
  authUserId: string;
  processInstanceId: string;
}): Promise<BallotBatchDecision> {
  const instance = await db.query.processInstances.findFirst({
    where: { id: processInstanceId },
    columns: {
      id: true,
      profileId: true,
      instanceData: true,
      currentStateId: true,
      processId: true,
      nextBallotSheetNumber: true,
    },
    with: {
      profile: { columns: { name: true, slug: true } },
      owner: {
        columns: {},
        with: { avatarImage: { columns: { name: true } } },
      },
    },
  });

  if (!instance) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  const { profileId, profile, owner, ...instanceColumns } = instance;

  if (!profileId || !profile) {
    throw new NotFoundError('Decision profile', processInstanceId);
  }

  await assertProfileAccess({
    user: { id: authUserId },
    profileId,
    permissions: [{ decisions: permission.ADMIN }],
  });

  return {
    instance: instanceColumns,
    profileId,
    decisionName: profile.name,
    decisionUrl: `${OPURLConfig('APP').ENV_URL}/decisions/${profile.slug}`,
    logoUrl: owner?.avatarImage?.name
      ? assetPublicUrl(owner.avatarImage.name)
      : null,
  };
}
