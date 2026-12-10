'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { useMaybeUser } from '@/utils/UserProvider';
import { trpc } from '@op/api/client';
import { logger } from '@op/logging/client';
import dynamic from 'next/dynamic';
import { usePostHog } from 'posthog-js/react';
import { useEffect, useRef, useState } from 'react';
import { ErrorBoundary } from 'react-error-boundary';

import { shouldReacceptPolicies } from '@/components/PolicyReacceptanceModal/eligibility';

import { isInLineForProcessAnnouncement } from './eligibility';
import {
  hasProcessAnnouncementCookie,
  setProcessAnnouncementCookie,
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
 * Announces self-serve process creation, once per account. Mounted in the
 * `(main)` layout only, so it never opens over the setup wizard, which lives
 * in `(no-header)`: someone the launch email sends straight to the wizard
 * isn't stopped by it, and having opened the wizard skips it for them.
 */
export const ProcessAnnouncement = () => {
  const user = useMaybeUser();
  const posthog = usePostHog();
  const utils = trpc.useUtils();
  // False until PostHog loads its flags, so the decision waits for them.
  const isWizardEnabled = useFeatureFlag('new_process_admin_enabled');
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
  const [open, setOpen] = useState(false);
  // Kept mounted after closing, so the close animation can play.
  const [hasOpened, setHasOpened] = useState(false);
  const hasAsked = useRef(false);
  const authUserId = user?.authUserId;

  useEffect(() => {
    if (
      hasAsked.current ||
      !authUserId ||
      metPolicyGate ||
      !isInLineForProcessAnnouncement({ user, isWizardEnabled, isWelcome }) ||
      hasProcessAnnouncementCookie(authUserId)
    ) {
      return;
    }

    hasAsked.current = true;

    // Asked directly, not through a query hook: the query cache is persisted
    // in the browser and would answer with what an earlier visit saw.
    utils.client.notifications.processAnnouncementSeen
      .query()
      .then(({ seen }) => {
        if (seen) {
          setProcessAnnouncementCookie(authUserId);

          return;
        }

        setOpen(true);
        setHasOpened(true);
        posthog.capture('process_announcement_shown');
      })
      .catch((error: unknown) => {
        logger.error('Process announcement could not ask if it was seen', {
          error,
        });
      });
  }, [
    authUserId,
    metPolicyGate,
    isWelcome,
    user,
    isWizardEnabled,
    utils,
    posthog,
  ]);

  // Recorded when the member dismisses it, not when it opens: a reload
  // mid-way brings it back, and so does a record that fails. Try it out does
  // not pass through here; arriving at the wizard records it.
  const dismiss = () => {
    setOpen(false);

    if (!authUserId) {
      return;
    }

    utils.client.notifications.markProcessAnnouncementSeen
      .mutate()
      .then(() => setProcessAnnouncementCookie(authUserId))
      .catch((error: unknown) => {
        logger.error('Process announcement was not recorded as seen', {
          error,
        });
      });
  };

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
      <ProcessAnnouncementDialog
        open={open}
        onOpenChange={(next) => {
          if (!next && open) {
            dismiss();
          }
        }}
      />
    </ErrorBoundary>
  );
};
