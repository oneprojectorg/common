'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { useMaybeUser } from '@/utils/UserProvider';
import { logger } from '@op/logging/client';
import dynamic from 'next/dynamic';
import { usePostHog } from 'posthog-js/react';
import { useEffect, useState } from 'react';
import { ErrorBoundary } from 'react-error-boundary';

import { shouldReacceptPolicies } from '@/components/PolicyReacceptanceModal/eligibility';

import { hasVisitedWizard } from '../CreateProcessWizard/wizardProgress';
import { isInLineForProcessAnnouncement } from './eligibility';
import {
  hasSeenProcessAnnouncement,
  markProcessAnnouncementSeen,
} from './seenCookie';

// Loaded only when it opens: most signed-in page loads never show it, so they
// never fetch the slides and their illustrations.
const ProcessAnnouncementDialog = dynamic(
  () =>
    import('./ProcessAnnouncementDialog').then(
      (module) => module.ProcessAnnouncementDialog,
    ),
  { ssr: false },
);

/**
 * Announces self-serve process creation, once per browser. Mounted in the
 * `(main)` layout only, so it never opens over the setup wizard, which lives
 * in `(no-header)`: someone the launch email sends straight to the wizard
 * isn't stopped by it, and having opened the wizard skips it for them.
 */
export const ProcessAnnouncement = () => {
  const user = useMaybeUser();
  const posthog = usePostHog();
  // False until PostHog loads its flags, so the decision waits for them.
  const isWizardEnabled = useFeatureFlag('new_process_admin_enabled');
  const [open, setOpen] = useState(false);
  // Kept mounted after closing, so the close animation can play.
  const [hasOpened, setHasOpened] = useState(false);
  // Accepting the policies refetches the account, which would otherwise open
  // this straight after the gate. A member who met the gate on this load waits
  // for the next one.
  const [metPolicyGate] = useState(() => shouldReacceptPolicies(user));
  // Read once, for the same reason: closing the welcome modal takes `?new=`
  // off the URL, and the flags may load after that.
  const [isWelcome] = useState(
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).has('new'),
  );

  useEffect(() => {
    if (
      metPolicyGate ||
      !isInLineForProcessAnnouncement({ user, isWizardEnabled, isWelcome }) ||
      hasSeenProcessAnnouncement() ||
      hasVisitedWizard()
    ) {
      return;
    }

    // Marked on opening rather than closing, so a reload or a link followed
    // mid-way can't bring it back. A browser that refuses the cookie would
    // show it on every visit, so it doesn't see it at all.
    if (markProcessAnnouncementSeen()) {
      setOpen(true);
      setHasOpened(true);
      posthog.capture('process_announcement_shown');
    }
  }, [metPolicyGate, isWelcome, user, isWizardEnabled, posthog]);

  if (!hasOpened) {
    return null;
  }

  return (
    // The announcement is an extra: if its code fails to load, the page under
    // it carries on without it.
    <ErrorBoundary
      fallback={null}
      onError={(error) =>
        logger.error('Process announcement failed to render', { error })
      }
    >
      <ProcessAnnouncementDialog open={open} onOpenChange={setOpen} />
    </ErrorBoundary>
  );
};
