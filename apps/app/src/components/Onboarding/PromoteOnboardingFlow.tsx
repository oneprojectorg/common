'use client';

import { useCompleteOnboarding } from '@/hooks/useCompleteOnboarding';
import { analyzeError, useConnectionStatus } from '@/utils/connectionErrors';
import { trpc } from '@op/api/client';
import { isSafeRedirectPath } from '@op/common/client';
import { logger } from '@op/logging/client';
import { Spinner } from '@op/sense/Spinner';
import { StepperProgressIndicator } from '@op/sense/Stepper';
import { toast } from '@op/sense/Toast';
import { useSearchParams } from 'next/navigation';
import React, { useCallback, useMemo, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import {
  MultiStepForm,
  ProgressComponentProps,
  StepProps,
} from '../MultiStepForm';
import { Portal } from '../Portal';
import {
  PersonalDetailsForm,
  validator as PersonalDetailsFormValidator,
} from './PersonalDetailsForm';
import {
  ToSAcceptanceScreen,
  validator as ToSStepValidator,
} from './ToSAcceptanceScreen';
import { useOnboardingFormStore } from './useOnboardingFormStore';

// Stable, since MultiStepForm re-validates every step when `schemas` changes.
const FULL_SCHEMAS = [PersonalDetailsFormValidator, ToSStepValidator];
const POLICY_SCHEMAS = [ToSStepValidator];

const ProgressInPortal = (props: ProgressComponentProps) => (
  <Portal id="top-slot">
    <StepperProgressIndicator {...props} />
  </Portal>
);

/**
 * Onboarding for an anonymous visitor who just upgraded (see LinkAccountPanel /
 * PromoteAccountModal), reached at `/start?promote=1`. Skips org joining:
 * personal details, accept ToS, then hard-navigate back to the decision with a
 * fresh cache. `details=0` (see getOnboardingPath) drops the personal details
 * and asks for the policies alone.
 */
export const PromoteOnboardingFlow = ({
  hasHydrated,
}: {
  hasHydrated: boolean;
}) => {
  const t = useTranslations();
  const isOnline = useConnectionStatus();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { personalDetails } = useOnboardingFormStore();
  const trpcUtils = trpc.useUtils();
  const completeOnboarding = useCompleteOnboarding();

  const searchParams = useSearchParams();
  const redirectParam = searchParams.get('redirect');
  const askPersonalDetails = searchParams.get('details') !== '0';
  // No fallback is safe for a non-member; the `redirect` back to their public
  // origin page is the only real return path.
  const promoteRedirect = isSafeRedirectPath(redirectParam)
    ? redirectParam
    : '/';

  const getStepValues = useCallback(() => {
    return askPersonalDetails ? [personalDetails, {}] : [{}];
  }, [askPersonalDetails, personalDetails]);

  const handleComplete = useCallback(async () => {
    if (!isOnline) {
      toast.error(t('No connection'), {
        description: t('checkConnectionHint'),
      });
      return;
    }

    setIsSubmitting(true);

    try {
      await completeOnboarding();
      await trpcUtils.account.getMyAccount.invalidate();
      if (!isSafeRedirectPath(redirectParam)) {
        // `/` sends a non-member into the walled garden (403) — track how often
        // onboarding dead-ends here.
        logger.warn(
          'Promote onboarding finished without a safe redirect; landing may be gated',
          { redirectParam },
        );
      }
      window.location.assign(promoteRedirect);
    } catch (err) {
      setIsSubmitting(false);
      const errorInfo = analyzeError(err);
      toast.error(
        errorInfo.isConnectionError
          ? t('Connection issue')
          : t("That didn't work"),
        {
          description: errorInfo.isConnectionError
            ? t('resubmitFormHint')
            : errorInfo.message,
        },
      );
    }
  }, [
    isOnline,
    completeOnboarding,
    trpcUtils,
    promoteRedirect,
    redirectParam,
    t,
  ]);

  const ToSStep = useMemo(() => {
    const Step = (props: StepProps) => (
      <ToSAcceptanceScreen
        onAccept={() => {
          void handleComplete();
        }}
        onGoBack={props.onBack}
        isSubmitting={isSubmitting}
      />
    );
    return Step;
  }, [handleComplete, isSubmitting]);
  const steps = useMemo(
    () => (askPersonalDetails ? [PersonalDetailsForm, ToSStep] : [ToSStep]),
    [askPersonalDetails, ToSStep],
  );

  if (isSubmitting) {
    return <Spinner className="size-6" />;
  }

  return (
    <MultiStepForm
      steps={steps}
      schemas={askPersonalDetails ? FULL_SCHEMAS : POLICY_SCHEMAS}
      ProgressComponent={ProgressInPortal}
      getStepValues={getStepValues}
      hasHydrated={hasHydrated}
    />
  );
};
