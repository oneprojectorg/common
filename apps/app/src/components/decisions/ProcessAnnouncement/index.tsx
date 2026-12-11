'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { useMaybeUser } from '@/utils/UserProvider';
import { trpc } from '@op/api/client';
import { logger } from '@op/logging/client';
import dynamic from 'next/dynamic';
import { usePostHog } from 'posthog-js/react';
import { useEffect, useState } from 'react';
import { ErrorBoundary } from 'react-error-boundary';

import { shouldReacceptPolicies } from '@/components/PolicyReacceptanceModal/eligibility';

import { isInLineForProcessAnnouncement } from './eligibility';

// Loaded on open: most page loads never show it.
const ProcessAnnouncementDialog = dynamic(
  () =>
    import('./ProcessAnnouncementDialog').then(
      (module) => module.ProcessAnnouncementDialog,
    ),
  { ssr: false },
);

/** Mounted in `(main)` only, so it never covers the wizard. */
export const ProcessAnnouncement = () => {
  const user = useMaybeUser();
  const posthog = usePostHog();
  // Both false until PostHog loads its flags.
  const isAnnouncementEnabled = useFeatureFlag('release-announce');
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
  const [mountedAt] = useState(Date.now);
  const [isDismissed, setIsDismissed] = useState(false);

  const { data, dataUpdatedAt } =
    trpc.notifications.processAnnouncementSeen.useQuery(undefined, {
      enabled:
        !metPolicyGate &&
        isInLineForProcessAnnouncement({
          user,
          isAnnouncementEnabled,
          isWizardEnabled,
          isWelcome,
        }),
    });
  const { mutate: recordSeen } =
    trpc.notifications.markProcessAnnouncementSeen.useMutation({
      onError: (error) => {
        logger.error('Process announcement was not recorded as seen', {
          error,
        });
      },
    });

  // The persisted query cache may hold an earlier visit's answer.
  const isUnseen = data?.seen === false && dataUpdatedAt >= mountedAt;

  useEffect(() => {
    if (isUnseen) {
      posthog.capture('process_announcement_shown');
    }
  }, [isUnseen, posthog]);

  if (!isUnseen) {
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
        open={!isDismissed}
        // Recorded on dismiss, not on open, so a reload mid-way brings it back.
        onOpenChange={(next) => {
          if (!next) {
            setIsDismissed(true);
            recordSeen();
          }
        }}
        onTryItOut={() => recordSeen()}
      />
    </ErrorBoundary>
  );
};
