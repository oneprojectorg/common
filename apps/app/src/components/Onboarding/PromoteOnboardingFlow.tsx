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
import React, { Suspense, useCallback, useMemo, useState } from 'react';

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

type DecisionRef = {
  kind: 'slug' | 'instanceId';
  value: string;
};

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

  const decisionRef = useMemo((): DecisionRef | null => {
    const legacyId = promoteRedirect.match(
      /\/profile\/[^/?#]+\/decisions\/([^/?#]+)/,
    )?.[1];
    if (legacyId) {
      return { kind: 'instanceId', value: legacyId };
    }
    const slug = promoteRedirect.match(/\/decisions\/([^/?#]+)/)?.[1];
    return slug ? { kind: 'slug', value: slug } : null;
  }, [promoteRedirect]);

  const renderSteps = (visibilityRef: DecisionRef | null) => (
    <PromoteOnboardingSteps
      hasHydrated={hasHydrated}
      decisionRef={visibilityRef}
      redirectParam={redirectParam}
      promoteRedirect={promoteRedirect}
    />
  );

  if (!decisionRef) {
    return renderSteps(null);
  }

  return (
    <APIErrorBoundary
      fallbacks={{
        401: () => renderSteps(null),
        403: () => renderSteps(null),
        404: () => renderSteps(null),
      }}
    >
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
  decisionRef,
  redirectParam,
  promoteRedirect,
}: {
  hasHydrated: boolean;
  decisionRef: DecisionRef | null;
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
      const resolveProcessInstanceId = async () => {
        if (!decisionRef) {
          return null;
        }
        if (decisionRef.kind === 'instanceId') {
          return decisionRef.value;
        }
        const decision = await trpcUtils.decision.getDecisionBySlug.fetch({
          slug: decisionRef.value,
        });
        return decision.processInstance.id;
      };

      if (
        decisionRef &&
        personalDetails?.mode === 'name' &&
        personalDetails.fullName
      ) {
        await renameProfile({
          name: personalDetails.fullName,
        });
        const processInstanceId = await resolveProcessInstanceId();
        if (processInstanceId) {
          await setProcessVisibility({
            processInstanceId,
            isAnonymous: false,
          });
        }
      }
      if (decisionRef && personalDetails?.mode === 'anonymous') {
        const processInstanceId = await resolveProcessInstanceId();
        if (processInstanceId) {
          await setProcessVisibility({
            processInstanceId,
            isAnonymous: true,
          });
        }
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
    decisionRef,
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
      steps={[decisionRef ? VisibilityStep : PersonalDetailsForm, ToSStep]}
      schemas={[
        decisionRef ? VisibilityStepValidator : PersonalDetailsFormValidator,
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
  decisionRef: DecisionRef;
  renderSteps: (visibilityRef: DecisionRef | null) => React.ReactNode;
}) => {
  const [decision] = trpc.decision.getDecisionBySlug.useSuspenseQuery({
    slug: decisionRef.value,
  });
  return renderSteps(
    allowsAnonymousParticipation(decision.processInstance.instanceData)
      ? decisionRef
      : null,
  );
};

const InstanceAnonymityGate = ({
  decisionRef,
  renderSteps,
}: {
  decisionRef: DecisionRef;
  renderSteps: (visibilityRef: DecisionRef | null) => React.ReactNode;
}) => {
  const [instance] = trpc.decision.getInstance.useSuspenseQuery({
    instanceId: decisionRef.value,
  });
  return renderSteps(
    allowsAnonymousParticipation(instance.instanceData) ? decisionRef : null,
  );
};
