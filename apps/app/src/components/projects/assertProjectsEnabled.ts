import { getUser } from '@/utils/getUser';
import { isServerFeatureEnabled } from '@op/common';
import { notFound } from 'next/navigation';

import { PROJECTS_FEATURE_FLAG } from './featureFlag';

/**
 * Renders not found while the projects flag is off for the viewer. A layout
 * in each route group that holds projects routes awaits it, and so does
 * `generateMetadata`, because they render in parallel.
 */
export const assertProjectsEnabled = async (): Promise<void> => {
  const user = await getUser();

  if (
    !user ||
    !(await isServerFeatureEnabled({
      key: PROJECTS_FEATURE_FLAG,
      distinctId: user.authUserId,
    }))
  ) {
    notFound();
  }
};
