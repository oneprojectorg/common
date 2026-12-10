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
import { useRecordProcessAnnouncementSeen } from './useRecordProcessAnnouncementSeen';

// Loaded on open: most page loads never show it.
const ProcessAnnouncementDialog = dynamic(
  () =>
    import('./ProcessAnnouncementDialog').then(
      (module) => module.ProcessAnnouncementDialog,
    ),
  { ssr: false },
);

/**
 * Announces self-serve process creation, once per account. Mounted in `(main)`
 * only, so it never covers the wizard.
 */
export const ProcessAnnouncement = () => {
  const user = useMaybeUser();
  const posthog = usePostHog();
  const utils = trpc.useUtils();
  const recordSeen = useRecordProcessAnnouncementSeen();
  // False until PostHog loads its flags.
  const isWizardEnabled = useFeatureFlag('new_process_admin_enabled');
  // Accepting the policies refetches the account; without this it would open
  // straight after the gate.
  const [metPolicyGate] = useState(() => shouldReacceptPolicies(user));
  // Read once: closing the welcome modal takes `?new=` off the URL.
  const [isWelcome] = useState(
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).has('new'),
  );
  // `closed` keeps the dialog mounted, so its close animation can play.
  const [state, setState] = useState<'idle' | 'open' | 'closed'>('idle');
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

    // Not a query hook: the persisted query cache would answer with what an
    // earlier visit saw.
    utils.client.notifications.processAnnouncementSeen
      .query()
      .then(({ seen }) => {
        if (seen) {
          setProcessAnnouncementCookie(authUserId);

          return;
        }

        setState('open');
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

  if (state === 'idle') {
    return null;
  }

  return (
    // Optional: a load failure must not break the page.
    <ErrorBoundary
      fallback={null}
      onError={(error) =>
        logger.error('Process announcement failed to render', { error })
      }
    >
      <ProcessAnnouncementDialog
        open={state === 'open'}
        // Recorded on dismiss, not on open, so a reload mid-way brings it back.
        onOpenChange={(next) => {
          if (!next) {
            setState('closed');
            recordSeen();
          }
        }}
      />
    </ErrorBoundary>
  );
};
