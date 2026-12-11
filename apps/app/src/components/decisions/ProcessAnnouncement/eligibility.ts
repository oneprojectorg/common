import type { CommonUser } from '@op/api/encoders';

import { shouldReacceptPolicies } from '@/components/PolicyReacceptanceModal/eligibility';

/**
 * Whether a viewer is in line for the process-creation announcement, before
 * the seen cookie is consulted.
 *
 * - Only genuine accounts: public visitors and anonymous sign-ins can't create
 *   a process.
 * - Only with `new_process_admin_enabled`, the flag the setup wizard is behind,
 *   so the announcement never points at a page that 404s.
 * - Not while the policy re-acceptance gate is up, so two modals never stack.
 * - Not on the newly-joined welcome (`?new=`), which has its own modal; a new
 *   member meets the announcement on a later visit.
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
