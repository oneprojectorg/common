import { getUser } from '@/utils/getUser';
import { assertWalledGardenAccess } from '@/utils/walledGarden';
import { isServerFeatureEnabled } from '@op/common';
import { notFound } from 'next/navigation';

import { PROJECTS_FEATURE_FLAG } from './featureFlag';

/**
 * Sends a logged-out viewer to login, and renders not found while the projects
 * flag is off. A layout in each route group that holds projects routes awaits
 * it, and so does `generateMetadata`, because they render in parallel.
 */
export const assertProjectsEnabled = async (): Promise<void> => {
  const user = await assertWalledGardenAccess(await getUser());

  const isEnabled = await isServerFeatureEnabled({
    key: PROJECTS_FEATURE_FLAG,
    distinctId: user.authUserId,
  });

  if (!isEnabled) {
    notFound();
  }
};
