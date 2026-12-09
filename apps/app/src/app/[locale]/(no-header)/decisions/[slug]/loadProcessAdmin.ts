import { getUser } from '@/utils/getUser';
import { isServerFeatureEnabled } from '@op/common';
import { forbidden, notFound } from 'next/navigation';
import { cache } from 'react';

import { loadDecision } from './(decision-view)/loadDecision';

type ProcessPageAudience = 'readers' | 'admins';

/**
 * The process page, for any signed-in viewer who can read the process
 * (`loadDecision` refuses the rest). Guests keep the old page until the
 * process page launches.
 */
export const loadProcessPage = (slug: string) =>
  loadProcessPageFor(slug, 'readers');

/** The process page's editors, for the process's admins only. */
export const loadProcessAdmin = (slug: string) =>
  loadProcessPageFor(slug, 'admins');

// As in the editor, the decision's own access decides who is an admin, network
// member or not. The flag is read only for a viewer the audience lets in.
const loadProcessPageFor = cache(
  async (slug: string, audience: ProcessPageAudience) => {
    const [user, decision] = await Promise.all([getUser(), loadDecision(slug)]);

    if (!user || user.isAnonymous) {
      forbidden();
    }
    if (
      audience === 'admins' &&
      !decision.decisionProfile.processInstance.access?.admin
    ) {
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
  },
);
