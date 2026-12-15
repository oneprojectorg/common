import { getUser } from '@/utils/getUser';
import { refuseDecisionViewer } from '@/utils/refuseDecisionViewer';
import { cache } from 'react';

import { loadDecision } from './(decision-view)/loadDecision';

/**
 * The process page's editors, for the process's admins only. As in the editor,
 * the decision's own access decides who is an admin, network member or not.
 */
export const loadProcessAdmin = cache(async (slug: string) => {
  const [user, decision] = await Promise.all([getUser(), loadDecision(slug)]);

  if (
    !user ||
    user.isAnonymous ||
    !decision.decisionProfile.processInstance.access?.admin
  ) {
    return refuseDecisionViewer();
  }

  return decision;
});
