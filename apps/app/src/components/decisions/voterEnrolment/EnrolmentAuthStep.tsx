'use client';

import { trpc } from '@op/api/client';
import { usePathname } from 'next/navigation';
import { type ReactNode, useEffect, useRef } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ClaimAccountDialogBody } from '../ClaimAccountDialogBody';
import { useDecisionTranslation } from '../DecisionTranslationContext';
import { ENROL_PARAM } from './enrolParam';
import type { EnrolmentScreen } from './voterEnrolmentAnalytics';

interface EnrolmentAuthStepProps {
  instanceId: string;
  onStepViewed: (step: EnrolmentScreen) => void;
  onBrowse: () => void;
}

// Returns to this page with `?enrol=1`, which reopens the dialog at the next step.
export const EnrolmentAuthStep = ({
  instanceId,
  onStepViewed,
  onBrowse,
}: EnrolmentAuthStepProps) => {
  const t = useTranslations('decisions.voterEnrolment');
  // next/navigation keeps the locale prefix, which the onboarding redirect needs.
  const pathname = usePathname();
  const translation = useDecisionTranslation();
  const [instance] = trpc.decision.getInstance.useSuspenseQuery({
    instanceId,
  });
  const screenRef = useRef<EnrolmentScreen>('welcome');

  useEffect(() => {
    onStepViewed(screenRef.current);
  }, [onStepViewed]);
  // A resent code stays on the same screen, so only changes are reported.
  const changeScreen = (next: EnrolmentScreen) => {
    if (next !== screenRef.current) {
      screenRef.current = next;
      onStepViewed(next);
    }
  };

  const processName = translation?.name ?? instance.name;
  const processDescription =
    translation?.overviewDescription ??
    instance.instanceData?.overview?.description;

  return (
    <ClaimAccountDialogBody
      returnPath={`${pathname}?${ENROL_PARAM}=1`}
      afterClaim="return"
      title={t.rich('welcomeTitle', {
        processName,
        bdi: (chunks: ReactNode) => <bdi>{chunks}</bdi>,
      })}
      description={
        processDescription ? (
          <bdi>{processDescription}</bdi>
        ) : (
          t('welcomeDescription')
        )
      }
      onBrowse={onBrowse}
      onScreenChange={(next) =>
        changeScreen(next === 'code' ? 'code' : 'welcome')
      }
    />
  );
};
