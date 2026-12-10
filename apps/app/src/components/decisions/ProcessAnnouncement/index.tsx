'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { useMaybeUser } from '@/utils/UserProvider';
import { trpc } from '@op/api/client';
import { logger } from '@op/logging/client';
import dynamic from 'next/dynamic';
import { usePostHog } from 'posthog-js/react';
import { Suspense, useEffect, useRef, useState } from 'react';
import { ErrorBoundary } from 'react-error-boundary';

import { shouldReacceptPolicies } from '@/components/PolicyReacceptanceModal/eligibility';

import { hasVisitedWizard } from '../CreateProcessWizard/wizardProgress';
import { isInLineForProcessAnnouncement } from './eligibility';
import {
  rememberProcessAnnouncementSeen,
  remembersProcessAnnouncementSeen,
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
  // Whether to ask the account if it has seen the announcement. Decided after
  // mount, because the cookies that can answer first are the browser's.
  const [shouldAsk, setShouldAsk] = useState(false);

  useEffect(() => {
    if (
      !metPolicyGate &&
      isInLineForProcessAnnouncement({ user, isWizardEnabled, isWelcome }) &&
      !remembersProcessAnnouncementSeen() &&
      !hasVisitedWizard()
    ) {
      setShouldAsk(true);
    }
  }, [metPolicyGate, isWelcome, user, isWizardEnabled]);

  if (!shouldAsk) {
    return null;
  }

  return (
    // The announcement is an extra: if it can't load or can't ask, the page
    // under it carries on without it.
    <ErrorBoundary
      fallback={null}
      onError={(error) =>
        logger.error('Process announcement failed to render', { error })
      }
    >
      <Suspense fallback={null}>
        <UnseenProcessAnnouncement />
      </Suspense>
    </ErrorBoundary>
  );
};

/** Opens the announcement for an account that has not met it yet. */
const UnseenProcessAnnouncement = () => {
  const posthog = usePostHog();
  const utils = trpc.useUtils();
  const [{ seen }] =
    trpc.notifications.processAnnouncementSeen.useSuspenseQuery();
  const markSeen = trpc.notifications.markProcessAnnouncementSeen.useMutation();
  const [open, setOpen] = useState(false);
  // Kept mounted after closing, so the close animation can play.
  const [hasOpened, setHasOpened] = useState(false);
  const hasDecided = useRef(false);

  useEffect(() => {
    if (hasDecided.current) {
      return;
    }

    hasDecided.current = true;

    if (seen) {
      rememberProcessAnnouncementSeen();

      return;
    }

    setOpen(true);
    setHasOpened(true);
    posthog.capture('process_announcement_shown');
  }, [seen, posthog]);

  // Recorded when the member dismisses it, not when it opens: a reload or a
  // lost connection mid-way brings it back. Try it out does not pass through
  // here; arriving at the wizard records it. If the record fails, the next
  // visit shows the announcement again.
  const dismiss = () => {
    setOpen(false);

    markSeen
      .mutateAsync()
      .then(() => {
        utils.notifications.processAnnouncementSeen.setData(undefined, {
          seen: true,
        });
        rememberProcessAnnouncementSeen();
      })
      .catch((error: unknown) => {
        logger.error('Process announcement was not recorded as seen', {
          error,
        });
      });
  };

  return hasOpened ? (
    <ProcessAnnouncementDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && open) {
          dismiss();
        }
      }}
    />
  ) : null;
};
