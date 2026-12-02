'use client';

import { useRelationshipMutations } from '@/hooks/useRelationshipMutations';
import { useUser } from '@/utils/UserProvider';
import { isJoinEligible } from '@/utils/isJoinEligible';
import { userCanInteract } from '@/utils/userCanInteract';
import { toast } from '@op/sense/Toast';
import { usePathname } from 'next/navigation';
import { useQueryState } from 'nuqs';
import { useEffect, useRef, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import {
  PENDING_ENGAGEMENT_PARAM,
  clearPendingEngagementProof,
  decideResumeStep,
  hasPendingEngagementProof,
  hasStoredPendingEngagementProof,
  parsePendingEngagement,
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
  const settledRef = useRef(false);
  const [announcement, setAnnouncement] = useState('');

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
  });

  useEffect(() => {
    if (settledRef.current) {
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
    settledRef.current = true;
    const settle = () => {
      clearPendingEngagementProof();
      void setRaw(null);
    };
    if (step.type === 'clear' || !pending) {
      settle();
      return;
    }
    const failureMessage =
      pending.action === 'like'
        ? t('resumeLikeFailed')
        : t('resumeFollowFailed');
    if (step.type === 'fail') {
      toast.error(failureMessage);
      settle();
      return;
    }
    const announce = () => {
      const message =
        pending.action === 'like'
          ? t('resumeLikeCounted')
          : t('resumeFollowCounted');
      toast.success(message);
      setAnnouncement(message);
    };
    if (!step.shouldWrite) {
      announce();
      settle();
      return;
    }
    const write = pending.action === 'like' ? handleLike : handleFollow;
    void write()
      .then(
        (outcome) => {
          if (outcome === 'applied') {
            announce();
          } else if (outcome === 'failed') {
            toast.error(failureMessage);
          }
          // 'superseded': the member toggled the same control while the
          // replay was draining. Their own press is the answer — announcing
          // either success or failure would contradict what they just did.
        },
        // The drain resolves failures as `false` rather than rejecting, so
        // this is insurance against a future regression. The param and the
        // proof must still clear, or the replay re-arms on the next mount.
        () => toast.error(failureMessage),
      )
      .finally(settle);
  });

  return (
    <span role="status" className="sr-only">
      {announcement}
    </span>
  );
};
