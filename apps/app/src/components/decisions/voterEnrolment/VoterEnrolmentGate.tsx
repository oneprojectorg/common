'use client';

import { useUser } from '@/utils/UserProvider';
import { trpc } from '@op/api/client';
import { Button } from '@op/sense/Button';
import { Dialog, DialogContent } from '@op/sense/Dialog';
import { FooterBar, FooterBarEnd, FooterBarStart } from '@op/sense/FooterBar';
import { useQueryState } from 'nuqs';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import { useTranslations } from '@/lib/i18n';

import { VoterEnrolmentDialogContent } from './VoterEnrolmentDialogContent';
import { ENROL_PARAM } from './enrolParam';
import {
  readEnrolmentDismissal,
  writeEnrolmentDismissal,
} from './enrolmentDismissal';
import { useVoterEnrolmentStatus } from './useVoterEnrolmentStatus';
import {
  type VoterEnrolmentStep,
  type VoterEnrolmentTrigger,
  useVoterEnrolmentAnalytics,
} from './voterEnrolmentAnalytics';

interface VoterEnrolmentGateProps {
  instanceId: string;
  /**
   * The viewer still has to register, so the bar stands in for the submit bar.
   * The gate stays mounted after they finish, to keep the confirmation open
   * while the page catches up.
   */
  showBar: boolean;
  /** A floating control that must stay clear of the bar, such as the mobile view switch. */
  aboveBar?: ReactNode;
}

/**
 * Stands in for the ballot's submit bar while the viewer has not registered
 * for a phase that asks voters to: a bar inviting them to register, and the
 * dialog that takes them through it. Never names the kind of term a ballot is
 * placed in; only the term's own label shows.
 *
 * The dialog opens from the bar, from `?enrol=1` (the redirect back from
 * account onboarding), or by itself for a signed-in voter who has not
 * finished. Closing it keeps it closed for the rest of the session.
 *
 * Reads `?enrol` through nuqs, so it must sit under a Suspense boundary.
 */
export const VoterEnrolmentGate = ({
  instanceId,
  showBar,
  aboveBar,
}: VoterEnrolmentGateProps) => {
  const t = useTranslations('decisions.voterEnrolment');
  const { user } = useUser();
  const utils = trpc.useUtils();
  const analytics = useVoterEnrolmentAnalytics(instanceId);
  const { rule, enrolment } = useVoterEnrolmentStatus(instanceId);
  const [enrolParam, setEnrolParam] = useQueryState(ENROL_PARAM);

  const [isOpenedFromBar, setIsOpenedFromBar] = useState(false);
  const [isDismissed, setIsDismissed] = useState(() =>
    readEnrolmentDismissal(instanceId),
  );
  const [isRegistered, setIsRegistered] = useState(false);
  const stepRef = useRef<VoterEnrolmentStep>('welcome');
  const pendingTriggerRef = useRef<VoterEnrolmentTrigger | null>(null);
  const isOpenTrackedRef = useRef(false);

  const isConfirmed = !!user && !user.isAnonymous;
  const shouldAutoOpen =
    isConfirmed &&
    rule !== null &&
    enrolment?.step !== 'enrolled' &&
    !isDismissed;
  const isOpen =
    isOpenedFromBar || (!isDismissed && enrolParam === '1') || shouldAutoOpen;

  useEffect(() => {
    if (!isOpen) {
      isOpenTrackedRef.current = false;
      return;
    }
    if (isOpenTrackedRef.current) {
      return;
    }
    isOpenTrackedRef.current = true;
    analytics.opened(
      pendingTriggerRef.current ?? (enrolParam === '1' ? 'url' : 'auto'),
    );
    pendingTriggerRef.current = null;
  }, [isOpen, enrolParam, analytics]);

  const openFromBar = () => {
    pendingTriggerRef.current = 'bar';
    setIsOpenedFromBar(true);
  };

  const close = () => {
    setIsOpenedFromBar(false);
    setIsDismissed(true);
    void setEnrolParam(null);

    if (isRegistered) {
      setIsRegistered(false);
      // Now a voter: the page re-renders with the ballot, which unmounts this.
      void utils.decision.getVoterEnrolment.invalidate({
        processInstanceId: instanceId,
      });
      void utils.decision.getVotingStatus.invalidate({
        processInstanceId: instanceId,
      });
      return;
    }

    writeEnrolmentDismissal(instanceId);
    analytics.dismissed(stepRef.current);
  };

  // Stable, since each step reports itself from an effect.
  const viewStep = useCallback(
    (step: VoterEnrolmentStep) => {
      stepRef.current = step;
      analytics.stepViewed(step);
    },
    [analytics],
  );

  return (
    <>
      {/* Same frame as the submit bar it replaces, so the view switch above
          rides on it the same way. */}
      {showBar ? (
        <div className="fixed inset-x-0 bottom-0 z-50 [&>[data-slot=mobile-view-switch]]:static [&>[data-slot=mobile-view-switch]]:pb-4">
          {aboveBar}
          <FooterBar
            position="static"
            className="bg-muted/95 max-md:*:gap-x-3 max-md:*:px-4 max-md:*:py-3"
          >
            <FooterBarStart className="min-w-0 flex-1 shrink">
              <p className="text-base max-md:text-sm">
                {t('browsingBarMessage')}
              </p>
            </FooterBarStart>
            <FooterBarEnd>
              <Button
                onClick={openFromBar}
                className="max-md:h-10 max-md:px-3.5 max-md:text-sm"
              >
                {t('startVotingAction')}
              </Button>
            </FooterBarEnd>
          </FooterBar>
        </div>
      ) : null}

      <Dialog
        open={isOpen}
        onOpenChange={(open) => {
          if (!open) {
            close();
          }
        }}
      >
        <DialogContent className="sm:max-w-128">
          <VoterEnrolmentDialogContent
            instanceId={instanceId}
            isRegistered={isRegistered}
            onRegistered={() => setIsRegistered(true)}
            onStepViewed={viewStep}
            onClose={close}
          />
        </DialogContent>
      </Dialog>
    </>
  );
};
