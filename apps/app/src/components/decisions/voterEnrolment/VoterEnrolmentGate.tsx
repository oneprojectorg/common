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
 * The dialog opens from the bar, or by itself for a signed-in voter who has
 * not finished. Closing it keeps it closed for the rest of the session, except
 * for the redirect back from account onboarding (`?enrol=1`), which reopens it
 * where the voter left off.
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
  // A voter who has finished has nothing to do here: `?enrol=1` can come
  // back with an enrolled voter who signed in through the dialog's own
  // login link. `isRegistered` outlives `needsEnrolment`: the confirmation
  // shows until it is closed, and the queries refresh then.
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
