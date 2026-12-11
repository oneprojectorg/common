import type { CommonUser } from '@op/api/encoders';

import { shouldReacceptPolicies } from '@/components/PolicyReacceptanceModal/eligibility';

/**
 * Whether the announcement may open, before asking if it was seen. It needs
 * the wizard flag, so it never points at a 404, and it waits behind the policy
 * gate and the `?new=` welcome, so two modals never stack.
 */
export const isInLineForProcessAnnouncement = ({
  user,
  isWizardEnabled,
  isWelcome,
}: {
  user: CommonUser | null | undefined;
  isWizardEnabled: boolean;
  isWelcome: boolean;
}): boolean =>
  Boolean(
    user &&
    !user.isAnonymous &&
    isWizardEnabled &&
    !isWelcome &&
    !shouldReacceptPolicies(user),
  );
