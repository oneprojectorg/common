import { getUser } from '@/utils/getUser';
import { isServerFeatureEnabled } from '@op/common';
import { forbidden, notFound } from 'next/navigation';
import { cache } from 'react';

import { loadDecision } from './(decision-view)/loadDecision';

/**
 * The process page's editors, for the process's admins only. As in the editor,
 * the decision's own access decides who is an admin, network member or not.
 * The flag is read only for a viewer let in.
 */
export const loadProcessAdmin = cache(async (slug: string) => {
  const [user, decision] = await Promise.all([getUser(), loadDecision(slug)]);

  if (!user || user.isAnonymous) {
    forbidden();
  }
  if (!decision.decisionProfile.processInstance.access?.admin) {
    forbidden();
  }

  const isEnabled = await isServerFeatureEnabled({
    key: 'new_process_admin_enabled',
    distinctId: user.authUserId,
  });

  if (!isEnabled) {
    notFound();
  }

  return decision;
});
