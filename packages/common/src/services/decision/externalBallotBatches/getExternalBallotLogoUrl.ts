import { db } from '@op/db/client';

import { assetPublicUrl } from '../../../utils/storage';

/** The avatar of the profile that owns the decision; null when it has none. */
export async function getExternalBallotLogoUrl(
  ownerProfileId: string | null,
): Promise<string | null> {
  if (!ownerProfileId) {
    return null;
  }

  const owner = await db.query.profiles.findFirst({
    where: { id: ownerProfileId },
    columns: {},
    with: { avatarImage: { columns: { name: true } } },
  });

  return owner?.avatarImage?.name
    ? assetPublicUrl(owner.avatarImage.name)
    : null;
}
