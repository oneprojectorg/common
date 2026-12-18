'use client';

import { useCompleteOnboarding } from '@/hooks/useCompleteOnboarding';
import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { analyzeError, useConnectionStatus } from '@/utils/connectionErrors';
import { trpc } from '@op/api/client';
import {
  allowsAnonymousParticipation,
  isSafeRedirectPath,
} from '@op/common/client';
import { logger } from '@op/logging/client';
import { Spinner } from '@op/sense/Spinner';
import { StepperProgressIndicator } from '@op/sense/Stepper';
import { toast } from '@op/sense/Toast';
import { useSearchParams } from 'next/navigation';
import React, {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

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
import {
  type PromoteDecisionRef,
  getPromoteDecisionRef,
} from './promoteDecisionRef';
import { useOnboardingFormStore } from './useOnboardingFormStore';

const ProgressInPortal = (props: ProgressComponentProps) => (
  <Portal id="top-slot">
    <StepperProgressIndicator {...props} />
  </Portal>
);

/**
 * Onboarding for an anonymous visitor who just upgraded (see LinkAccountPanel /
 * PromoteAccountModal), reached at `/start?promote=1`. Skips org joining:
 * visibility choice, accept ToS, then hard-navigate back to the decision with a
 * fresh cache.
 */
export const PromoteOnboardingFlow = ({
  hasHydrated,
}: {
  hasHydrated: boolean;
}) => {
  const searchParams = useSearchParams();
  const redirectParam = searchParams.get('redirect');
  // No fallback is safe for a non-member; the `redirect` back to their public
  // origin page is the only real return path.
  const promoteRedirect = isSafeRedirectPath(redirectParam)
    ? redirectParam
    : '/';

  const decisionRef = useMemo(
    () => getPromoteDecisionRef(searchParams, promoteRedirect),
    [searchParams, promoteRedirect],
  );

  const renderSteps = (processInstanceId: string | null) => (
    <PromoteOnboardingSteps
      hasHydrated={hasHydrated}
      processInstanceId={processInstanceId}
      redirectParam={redirectParam}
      promoteRedirect={promoteRedirect}
    />
  );

  if (!decisionRef) {
    return renderSteps(null);
  }

  return (
    <APIErrorBoundary fallbacks={{ default: () => renderSteps(null) }}>
      <Suspense fallback={<Spinner className="size-6" />}>
        {decisionRef.kind === 'slug' ? (
          <SlugAnonymityGate
            decisionRef={decisionRef}
            renderSteps={renderSteps}
          />
        ) : (
          <InstanceAnonymityGate
            decisionRef={decisionRef}
            renderSteps={renderSteps}
          />
        )}
      </Suspense>
    </APIErrorBoundary>
  );
};

const PromoteOnboardingSteps = ({
  hasHydrated,
  processInstanceId,
  redirectParam,
  promoteRedirect,
}: {
  hasHydrated: boolean;
  processInstanceId: string | null;
  redirectParam: string | null;
  promoteRedirect: string;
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

  // The claim made the account a named one. Until the visitor chooses, keep
  // them anonymous in the process they came from, so leaving onboarding early
  // does not attach their activity to their name.
  const openingVisibility = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    if (!processInstanceId) {
      return;
    }
    const opening = setProcessVisibility({
      processInstanceId,
      isAnonymous: true,
    }).catch((error: unknown) => {
      logger.error('Promote onboarding could not keep the visitor anonymous', {
        error,
      });
    });
    openingVisibility.current = Promise.all([
      openingVisibility.current,
      opening,
    ]);
  }, [processInstanceId, setProcessVisibility]);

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
      await openingVisibility.current;
      if (processInstanceId && personalDetails?.mode === 'name') {
        if (personalDetails.fullName) {
          await renameProfile({ name: personalDetails.fullName });
        }
        await setProcessVisibility({ processInstanceId, isAnonymous: false });
      }
      if (processInstanceId && personalDetails?.mode === 'anonymous') {
        await setProcessVisibility({ processInstanceId, isAnonymous: true });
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
    processInstanceId,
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
      steps={[
        processInstanceId ? VisibilityStep : PersonalDetailsForm,
        ToSStep,
      ]}
      schemas={[
        processInstanceId
          ? VisibilityStepValidator
          : PersonalDetailsFormValidator,
        ToSStepValidator,
      ]}
      ProgressComponent={ProgressInPortal}
      getStepValues={getStepValues}
      hasHydrated={hasHydrated}
    />
  );
};

const SlugAnonymityGate = ({
  decisionRef,
  renderSteps,
}: {
  decisionRef: PromoteDecisionRef;
  renderSteps: (processInstanceId: string | null) => React.ReactNode;
}) => {
  const [decision] = trpc.decision.getDecisionBySlug.useSuspenseQuery({
    slug: decisionRef.value,
  });
  return renderSteps(
    allowsAnonymousParticipation(decision.processInstance.instanceData)
      ? decision.processInstance.id
      : null,
  );
};

const InstanceAnonymityGate = ({
  decisionRef,
  renderSteps,
}: {
  decisionRef: PromoteDecisionRef;
  renderSteps: (processInstanceId: string | null) => React.ReactNode;
}) => {
  const [instance] = trpc.decision.getInstance.useSuspenseQuery({
    instanceId: decisionRef.value,
  });
  return renderSteps(
    allowsAnonymousParticipation(instance.instanceData) ? instance.id : null,
  );
};
