'use client';

import { useRelationshipMutations } from '@/hooks/useRelationshipMutations';
import { useUser } from '@/utils/UserProvider';
import { isJoinEligible } from '@/utils/isJoinEligible';
import { userCanInteract } from '@/utils/userCanInteract';
import { trpc } from '@op/api/client';
import type { DecisionAccess } from '@op/api/encoders';
import type { Proposal } from '@op/common/client';
import { logger } from '@op/logging/client';
import { usePathname, useRouter } from 'next/navigation';

import {
  type EngagementAction,
  PENDING_ENGAGEMENT_PARAM,
  savePendingEngagementProof,
  serializePendingEngagement,
} from '@/components/decisions/pendingEngagement';

/**
 * Whether the viewer's access on a decision admits Like/Follow.
 *
 * Mirrors the server's OR: `assertPostWriteAccess` admits `{ profile: ADMIN }`
 * or `{ decisions: SUBMIT_PROPOSALS }`, so an admin without an explicit
 * submitter role can still engage. Both the browse card and the proposal page
 * read this — the two gates drifted before, and the page hid controls the API
 * would have accepted.
 */
export const canEngageWithProposals = (
  access?: Pick<DecisionAccess, 'admin' | 'submitProposals'> | null,
) => access?.submitProposals === true || access?.admin === true;

/** Like/follow state and handlers for a proposal's engagement controls. */
export interface ProposalEngagement {
  isLiked: boolean;
  isFollowed: boolean;
  onLike: () => void;
  /** Absent for a proposal's own author — see {@link useProposalEngagement}. */
  onFollow?: () => void;
}

/**
 * Like/follow for a proposal, shared by the card's metric toggles and the
 * detail view's engagement row so the two can't drift.
 *
 * Returns `undefined` when the viewer can't act — anonymous visitors, roles
 * without engagement access on the parent decision, and a relationship list
 * that never loaded. Callers render the counts as plain numbers in that case
 * rather than dead controls.
 *
 * An author gets no `onFollow`: they're the proposal's audience by definition.
 * Nothing writes that follow for them, so their own follower count doesn't
 * include them — this hides a control product doesn't want, it doesn't model a
 * relationship. Like is unaffected.
 *
 * Counts are NOT read here. They live on the proposal row the caller already
 * has, which the mutation refetches via `listProposals`. Don't source a count
 * from `decision.getProposal` instead — nothing invalidates that on
 * like/follow, so the number would sit frozen while the toggle flips.
 */
export function useProposalEngagement({
  proposal,
  canEngage = false,
}: {
  proposal: Pick<Proposal, 'profileId' | 'processInstanceId' | 'submittedBy'>;
  /** Mirrors the server-side engagement gate on the parent decision. */
  canEngage?: boolean;
}): ProposalEngagement | undefined {
  const { user } = useUser();
  const router = useRouter();
  const pathname = usePathname();
  const canToggle = userCanInteract(user) && canEngage;
  const canJoinToEngage = !canToggle && canEngage && isJoinEligible(user);

  const utils = trpc.useUtils();
  const { data: instance } = trpc.decision.getInstance.useQuery(
    { instanceId: proposal.processInstanceId },
    { enabled: canJoinToEngage },
  );
  const currentPhaseId = instance?.currentStateId ?? null;

  const { isLiked, isFollowed, stateUnknown, handleLike, handleFollow } =
    useRelationshipMutations({
      targetProfileId: proposal.profileId,
      enabled: canToggle,
      invalidateQueries: [{ processInstanceId: proposal.processInstanceId }],
    });

  if (!canToggle) {
    if (canJoinToEngage) {
      // Plain navigation, not nuqs' useQueryState — this list-rendered path
      // must not need a Suspense boundary of its own.
      const resolvePhaseId = async () => {
        if (currentPhaseId) {
          return currentPhaseId;
        }
        try {
          const loaded = await utils.decision.getInstance.fetch({
            instanceId: proposal.processInstanceId,
          });
          return loaded.currentStateId ?? null;
        } catch (error) {
          logger.warn('Join modal opened without a pending engagement', {
            error,
          });
          return null;
        }
      };

      const openJoinModal = (action: EngagementAction) => async () => {
        const phaseId = await resolvePhaseId();
        const params = new URLSearchParams(window.location.search);
        params.set('join', action);
        if (phaseId) {
          const serialized = serializePendingEngagement({
            action,
            profileId: proposal.profileId,
            phaseId,
          });
          params.set(PENDING_ENGAGEMENT_PARAM, serialized);
          savePendingEngagementProof(serialized, pathname);
        }
        router.push(`${pathname}?${params.toString()}`);
      };

      return {
        isLiked: false,
        isFollowed: false,
        onLike: () => void openJoinModal('like')(),
        onFollow: () => void openJoinModal('follow')(),
      };
    }
    return undefined;
  }

  // With nothing loaded both flags read false for want of data, which would
  // render every toggle unpressed and turn the next click into a redundant add.
  if (stateUnknown) {
    return undefined;
  }

  // `submittedByProfileId` is the author's current profile at submit time, the
  // same id `useUser` exposes. Anonymous submissions keep it — `isAnonymous`
  // only hides the name.
  const isAuthor =
    proposal.submittedBy?.id !== undefined &&
    proposal.submittedBy.id === user?.currentProfile?.id;

  return {
    isLiked,
    isFollowed,
    onLike: handleLike,
    // Keep the toggle for an author who already follows, or they'd be stuck
    // following with no way to undo it.
    onFollow: isAuthor && !isFollowed ? undefined : handleFollow,
  };
}
