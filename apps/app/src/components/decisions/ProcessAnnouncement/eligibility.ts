import type { CommonUser } from '@op/api/encoders';

import { shouldReacceptPolicies } from '@/components/PolicyReacceptanceModal/eligibility';

/**
 * Whether the announcement may open, before asking if it was seen. It waits
 * behind the policy gate and the `?new=` welcome, so two modals never stack.
 */
export const isInLineForProcessAnnouncement = ({
  user,
  isWelcome,
}: {
  user: CommonUser | null | undefined;
  isWelcome: boolean;
}): boolean =>
  Boolean(
    user && !user.isAnonymous && !isWelcome && !shouldReacceptPolicies(user),
  );
