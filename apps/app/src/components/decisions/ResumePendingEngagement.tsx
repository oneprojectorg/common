'use client';

import { useRelationshipMutations } from '@/hooks/useRelationshipMutations';
import { useUser } from '@/utils/UserProvider';
import { isJoinEligible } from '@/utils/isJoinEligible';
import { userCanInteract } from '@/utils/userCanInteract';
import { getDecisionCommonProperties } from '@op/analytics/client-utils';
import { toast } from '@op/sense/Toast';
import { usePathname } from 'next/navigation';
import { useQueryState } from 'nuqs';
import { usePostHog } from 'posthog-js/react';
import { useEffect, useRef } from 'react';

import { useTranslations } from '@/lib/i18n';

import {
  PENDING_ENGAGEMENT_PARAM,
  clearPendingEngagementProof,
  decideResumeStep,
  hasPendingEngagementProof,
  hasStoredPendingEngagementProof,
  parsePendingEngagement,
  runResumeStep,
} from './pendingEngagement';

export const ResumePendingEngagement = ({
  canEngage,
  processInstanceId,
}: {
  canEngage: boolean;
  processInstanceId: string;
}) => {
  const t = useTranslations('decisions');
  const posthog = usePostHog();
  const { user } = useUser();
  const pathname = usePathname();
  const [raw, setRaw] = useQueryState(PENDING_ENGAGEMENT_PARAM);
  const pending = parsePendingEngagement(raw);
  const settledRef = useRef<string | null>(null);

  const {
    isLiked,
    isFollowed,
    stateUnknown,
    lookupFailed,
    handleLike,
    handleFollow,
  } = useRelationshipMutations({
    targetProfileId: pending?.profileId,
    enabled: Boolean(pending) && userCanInteract(user) && canEngage,
    errorToasts: false,
    expectedPhaseId: pending?.phaseId,
  });

  useEffect(() => {
    if (raw === null) {
      settledRef.current = null;
    } else if (settledRef.current === raw) {
      return;
    }
    const step = decideResumeStep({
      raw,
      pending,
      hasProof:
        raw !== null && hasPendingEngagementProof({ raw, path: pathname }),
      strayProof: raw === null && hasStoredPendingEngagementProof(),
      isJoinEligible: isJoinEligible(user),
      canInteract: userCanInteract(user),
      canEngage,
      stateUnknown,
      lookupFailed,
      isLiked,
      isFollowed,
    });
    if (step.type === 'idle' || step.type === 'wait') {
      return;
    }
    settledRef.current = raw;
    const settle = () => {
      clearPendingEngagementProof();
      void setRaw(null);
    };
    if (step.type === 'clear' || !pending) {
      settle();
      return;
    }
    const isLike = pending.action === 'like';
    const report = (outcome: 'applied' | 'failed') =>
      posthog?.capture(
        'pending_engagement_replayed',
        getDecisionCommonProperties({
          decisionInstanceId: processInstanceId,
          additionalProps: {
            action: pending.action,
            outcome,
            proposal_profile_id: pending.profileId,
            phase_id: pending.phaseId,
          },
        }),
      );
    void runResumeStep({
      step,
      write: isLike ? handleLike : handleFollow,
      onApplied: () => {
        report('applied');
        toast.success(
          isLike ? t('resumeLikeCounted') : t('resumeFollowCounted'),
        );
      },
      onFailed: () => {
        report('failed');
        toast.error(isLike ? t('resumeLikeFailed') : t('resumeFollowFailed'));
      },
    }).finally(settle);
  });

  return null;
};
