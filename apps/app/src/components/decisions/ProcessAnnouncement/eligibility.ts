import type { CommonUser } from '@op/api/encoders';

import { shouldReacceptPolicies } from '@/components/PolicyReacceptanceModal/eligibility';

/**
 * Whether the announcement may open, before asking if it was seen. It needs
 * its own flag and the wizard flag, so it never points at a 404, and it waits
 * behind the policy gate and the `?new=` welcome, so two modals never stack.
 */
export const isInLineForProcessAnnouncement = ({
  user,
  isAnnouncementEnabled,
  isWizardEnabled,
  isWelcome,
}: {
  user: CommonUser | null | undefined;
  isAnnouncementEnabled: boolean;
  isWizardEnabled: boolean;
  isWelcome: boolean;
}): boolean =>
  Boolean(
    user &&
    !user.isAnonymous &&
    isAnnouncementEnabled &&
    isWizardEnabled &&
    !isWelcome &&
    !shouldReacceptPolicies(user),
  );
