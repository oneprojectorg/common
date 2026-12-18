'use client';

import { useRelationshipMutations } from '@/hooks/useRelationshipMutations';
import { useUser } from '@/utils/UserProvider';
import { isJoinEligible } from '@/utils/isJoinEligible';
import { userCanInteract } from '@/utils/userCanInteract';
import { toast } from '@op/sense/Toast';
import { usePathname } from 'next/navigation';
import { useQueryState } from 'nuqs';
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
}: {
  canEngage: boolean;
}) => {
  const t = useTranslations('decisions');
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
    void runResumeStep({
      step,
      write: isLike ? handleLike : handleFollow,
      onApplied: () =>
        toast.success(
          isLike ? t('resumeLikeCounted') : t('resumeFollowCounted'),
        ),
      onFailed: () =>
        toast.error(isLike ? t('resumeLikeFailed') : t('resumeFollowFailed')),
    }).finally(settle);
  });

  return null;
};
