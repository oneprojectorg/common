'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { useUser } from '@/utils/UserProvider';
import { isJoinEligible } from '@/utils/isJoinEligible';
import { Button } from '@op/sense/Button';
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import { Spinner } from '@op/sense/Spinner';
import { Suspense } from 'react';

import { useTranslations } from '@/lib/i18n';

import { EnrolmentAuthStep } from './EnrolmentAuthStep';
import { EnrolmentSuccessStep } from './EnrolmentSuccessStep';
import { EnrolmentWhereStep } from './EnrolmentWhereStep';
import type { VoterEnrolmentStep } from './voterEnrolmentAnalytics';

interface VoterEnrolmentDialogContentProps {
  instanceId: string;
  /** The voter finished in this dialog; it shows the confirmation. */
  isRegistered: boolean;
  onRegistered: () => void;
  onStepViewed: (step: VoterEnrolmentStep) => void;
  onClose: () => void;
}

/**
 * The enrolment dialog's body. Which screen shows follows from who the viewer
 * is: a visitor without an account signs in first (the redirect through
 * onboarding brings them back here), a signed-in voter places their ballot and
 * affirms, and a voter who just finished sees the confirmation.
 */
export const VoterEnrolmentDialogContent = (
  props: VoterEnrolmentDialogContentProps,
) => (
  <APIErrorBoundary
    fallbacks={{
      default: ({ resetErrorBoundary }) => (
        <EnrolmentLoadError onRetry={resetErrorBoundary} />
      ),
    }}
  >
    <Suspense fallback={<EnrolmentLoading />}>
      <EnrolmentSteps {...props} />
    </Suspense>
  </APIErrorBoundary>
);

const EnrolmentSteps = ({
  instanceId,
  isRegistered,
  onRegistered,
  onStepViewed,
  onClose,
}: VoterEnrolmentDialogContentProps) => {
  const { user } = useUser();

  if (isRegistered) {
    return (
      <EnrolmentSuccessStep
        instanceId={instanceId}
        onStepViewed={onStepViewed}
        onDone={onClose}
      />
    );
  }

  if (isJoinEligible(user)) {
    return (
      <EnrolmentAuthStep
        instanceId={instanceId}
        onStepViewed={onStepViewed}
        onBrowse={onClose}
      />
    );
  }

  return (
    <EnrolmentWhereStep
      instanceId={instanceId}
      onStepViewed={onStepViewed}
      onRegistered={onRegistered}
    />
  );
};

const EnrolmentLoading = () => {
  const t = useTranslations('decisions.voterEnrolment');

  return (
    <div className="flex flex-col items-center gap-4 px-6 py-12">
      <DialogTitle className="sr-only">{t('loadingTitle')}</DialogTitle>
      <Spinner aria-hidden className="size-6 text-muted-foreground" />
    </div>
  );
};

const EnrolmentLoadError = ({ onRetry }: { onRetry: () => void }) => {
  const t = useTranslations();

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-center">
          {t('Something went wrong')}
        </DialogTitle>
        <DialogDescription className="text-center">
          {t('decisions.voterEnrolment.loadError')}
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button onClick={onRetry}>{t('Try again')}</Button>
      </DialogFooter>
    </>
  );
};
