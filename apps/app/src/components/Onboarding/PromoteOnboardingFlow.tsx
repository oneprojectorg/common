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
import {
  VisibilityStep,
  validator as VisibilityStepValidator,
} from './VisibilityStep';
import { useOnboardingFormStore } from './useOnboardingFormStore';

const ProgressInPortal = (props: ProgressComponentProps) => (
  <Portal id="top-slot">
    <StepperProgressIndicator {...props} />
  </Portal>
);

/**
 * Onboarding for an anonymous visitor who just upgraded (see LinkAccountPanel /
 * PromoteAccountModal), reached at `/start?promote=1`. Skips org joining: the
 * visibility choice (show my name / stay anonymous), accept ToS, then
 * hard-navigate back to the decision with a fresh cache.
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
  const { mutateAsync: renameProfile } =
    trpc.account.updateUserProfile.useMutation();
  const { mutateAsync: setProcessVisibility } =
    trpc.decision.setProcessVisibility.useMutation();

  const searchParams = useSearchParams();
  const redirectParam = searchParams.get('redirect');
  // No fallback is safe for a non-member; the `redirect` back to their public
  // origin page is the only real return path.
  const promoteRedirect = isSafeRedirectPath(redirectParam)
    ? redirectParam
    : '/';

  // Anonymity is a per-process choice, so the visibility step appears only
  // when the claim flow carries a decision to return to: the redirect path is
  // that context. An ordinary signup keeps the personal-details step.
  const decisionSlug = useMemo(
    () => promoteRedirect.match(/\/decisions\/([^/?#]+)/)?.[1] ?? null,
    [promoteRedirect],
  );

  const getStepValues = useCallback(() => {
    return [personalDetails, {}];
  }, [personalDetails]);

  const handleComplete = useCallback(async () => {
    if (!isOnline) {
      toast.error(t('No connection'), {
        description: t('checkConnectionHint'),
      });
      return;
    }

    setIsSubmitting(true);

    try {
      if (
        decisionSlug &&
        personalDetails?.mode === 'name' &&
        personalDetails.fullName
      ) {
        await renameProfile({
          name: personalDetails.fullName,
        });
        // "Show my name" must also clear a membership row the backfill or a
        // retried earlier attempt left anonymous, or the proposal they just
        // submitted would keep the saved pseudonym.
        const decision = await trpcUtils.decision.getDecisionBySlug.fetch({
          slug: decisionSlug,
        });
        await setProcessVisibility({
          processInstanceId: decision.processInstance.id,
          isAnonymous: false,
        });
      }
      if (decisionSlug && personalDetails?.mode === 'anonymous') {
        // "Stay anonymous" is a promise about this process: write the
        // membership row before leaving, or the proposal they just submitted
        // would come back under their claimed name.
        const decision = await trpcUtils.decision.getDecisionBySlug.fetch({
          slug: decisionSlug,
        });
        await setProcessVisibility({
          processInstanceId: decision.processInstance.id,
          isAnonymous: true,
        });
      }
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
    renameProfile,
    setProcessVisibility,
    decisionSlug,
    personalDetails,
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

  if (isSubmitting) {
    return <Spinner className="size-6" />;
  }

  return (
    <MultiStepForm
      steps={[decisionSlug ? VisibilityStep : PersonalDetailsForm, ToSStep]}
      schemas={[
        decisionSlug ? VisibilityStepValidator : PersonalDetailsFormValidator,
        ToSStepValidator,
      ]}
      ProgressComponent={ProgressInPortal}
      getStepValues={getStepValues}
      hasHydrated={hasHydrated}
    />
  );
};
