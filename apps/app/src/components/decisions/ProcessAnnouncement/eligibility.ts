import type { CommonUser } from '@op/api/encoders';

import { shouldReacceptPolicies } from '@/components/PolicyReacceptanceModal/eligibility';

/**
 * Whether the announcement may open, before asking if it was seen. It waits
 * behind the policy gate and the `?new=` welcome, so two modals never stack.
 */
export const isInLineForProcessAnnouncement = ({
  user,
  isAnnouncementEnabled,
  isWelcome,
}: {
  user: CommonUser | null | undefined;
  isAnnouncementEnabled: boolean;
  isWelcome: boolean;
}): boolean =>
  Boolean(
    user &&
    !user.isAnonymous &&
    isAnnouncementEnabled &&
    !isWelcome &&
    !shouldReacceptPolicies(user),
  );
