'use client';

import { useUser } from '@/utils/UserProvider';
import { trpc } from '@op/api/client';
import { Button } from '@op/sense/Button';
import { Dialog, DialogContent } from '@op/sense/Dialog';
import { FooterBar, FooterBarEnd, FooterBarStart } from '@op/sense/FooterBar';
import dynamic from 'next/dynamic';
import { useQueryState } from 'nuqs';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import { useTranslations } from '@/lib/i18n';

import { BallotBottomBar } from '../BallotBottomBar';
import { EnrolmentLoading } from './EnrolmentLoading';
import { ENROL_PARAM } from './enrolParam';
import {
  readEnrolmentDismissal,
  writeEnrolmentDismissal,
} from './enrolmentDismissal';
import { useVoterEnrolmentStatus } from './useVoterEnrolmentStatus';
import {
  type EnrolmentScreen,
  type VoterEnrolmentTrigger,
  useVoterEnrolmentAnalytics,
} from './voterEnrolmentAnalytics';

// Most ballots never open the dialog, so its steps load when it does.
const VoterEnrolmentDialogContent = dynamic(
  () =>
    import('./VoterEnrolmentDialogContent').then(
      (module) => module.VoterEnrolmentDialogContent,
    ),
  { loading: () => <EnrolmentLoading /> },
);

interface VoterEnrolmentGateProps {
  instanceId: string;
  /** False once registered; the gate stays mounted to keep the confirmation open. */
  showBar: boolean;
  aboveBar?: ReactNode;
}

/**
 * Closing the dialog keeps it closed for the session, except that `?enrol=1`
 * reopens it. Reads `?enrol` through nuqs, so it must sit under Suspense.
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
  const { needsEnrolment } = useVoterEnrolmentStatus(instanceId);
  const [enrolParam, setEnrolParam] = useQueryState(ENROL_PARAM);

  const [isOpenedFromBar, setIsOpenedFromBar] = useState(false);
  const [isDismissed, setIsDismissed] = useState(() =>
    readEnrolmentDismissal(instanceId),
  );
  const [isRegistered, setIsRegistered] = useState(false);
  const screenRef = useRef<EnrolmentScreen>('welcome');
  const isOpenTrackedRef = useRef(false);

  const isConfirmed = !!user && !user.isAnonymous;
  const isFromUrl = enrolParam === '1';
  // `?enrol=1` can bring back an already-enrolled voter. `isRegistered`
  // outlives `needsEnrolment` so the confirmation stays until closed.
  const isOpen =
    isRegistered ||
    (needsEnrolment &&
      (isOpenedFromBar || isFromUrl || (isConfirmed && !isDismissed)));
  const trigger: VoterEnrolmentTrigger = isOpenedFromBar
    ? 'bar'
    : isFromUrl
      ? 'url'
      : 'auto';

  useEffect(() => {
    if (!isOpen) {
      isOpenTrackedRef.current = false;
      return;
    }
    if (isOpenTrackedRef.current) {
      return;
    }
    isOpenTrackedRef.current = true;
    analytics.opened(trigger);
  }, [isOpen, trigger, analytics]);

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
    analytics.dismissed(screenRef.current);
  };

  // Stable, since each screen reports itself from an effect.
  const viewScreen = useCallback(
    (screen: EnrolmentScreen) => {
      screenRef.current = screen;
      analytics.stepViewed(screen);
    },
    [analytics],
  );

  return (
    <>
      {showBar ? (
        <BallotBottomBar aboveBar={aboveBar}>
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
                onClick={() => setIsOpenedFromBar(true)}
                className="max-md:h-10 max-md:px-3.5 max-md:text-sm"
              >
                {t('startVotingAction')}
              </Button>
            </FooterBarEnd>
          </FooterBar>
        </BallotBottomBar>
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
            onStepViewed={viewScreen}
            onClose={close}
          />
        </DialogContent>
      </Dialog>
    </>
  );
};
