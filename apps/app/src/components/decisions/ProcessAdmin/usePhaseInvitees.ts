'use client';

import { trpc } from '@op/api/client';
import type { DecisionPhase, PhaseInvitee } from '@op/api/encoders';
import { nextCursor } from '@op/common/client';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';
import { useCallback, useMemo, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { getPhaseSaveScope, useStoreSavedPhase } from './useSavePhase';

export type PhaseInviteOnlyState = ReturnType<typeof usePhaseInviteOnly>;

export type PhaseInviteesState = ReturnType<typeof usePhaseInvitees>;

export type InviteeStatus = PhaseInvitee['status'];

/** The switch saves at once and on its own, outside the buffered phase draft. */
export function usePhaseInviteOnly({
  slug,
  phase,
}: {
  slug: string;
  phase: DecisionPhase;
}) {
  const t = useTranslations('decisions.processAdmin');
  const storeSavedPhase = useStoreSavedPhase(slug);
  // What the last switch asked for, shown until its save settles. A failed save falls back to the saved flag.
  const [requested, setRequested] = useState<boolean | null>(null);
  const save = trpc.decision.updatePhase.useMutation({
    scope: { id: getPhaseSaveScope(slug) },
    onSuccess: storeSavedPhase,
    onError: (error) => {
      logger.error('Phase invite-only save failed', { error });
      toast.error(t('saveError'));
    },
  });

  return {
    // A phase not saved yet has no row to hold the flag or any invitees.
    isInviteOnly:
      phase.id !== null && (requested ?? phase.inviteOnly !== false),
    /** A switch is waiting for the server, so the flag shown is not confirmed yet. */
    isSaving: requested !== null,
    setInviteOnly: (inviteOnly: boolean) => {
      if (phase.id === null) {
        return;
      }
      setRequested(inviteOnly);
      save.mutate(
        { phaseId: phase.id, data: { inviteOnly } },
        // Only the latest switch runs this, so an earlier save cannot end the wait of a later one.
        { onSettled: () => setRequested(null) },
      );
    },
  };
}

/** Suspends on the first page and the counts. `phaseId` is the phase's row id. */
export function usePhaseInvitees(phaseId: string, status?: InviteeStatus) {
  const t = useTranslations('decisions.processAdmin');
  const utils = trpc.useUtils();
  const [counts] = usePhaseInviteeCounts([phaseId]);
  const [data, query] =
    trpc.decision.listPhaseInvitees.useSuspenseInfiniteQuery(
      toListInput(phaseId, status),
      { getNextPageParam: nextCursor },
    );
  const people = useMemo(
    () => data.pages.flatMap((page) => page.items),
    [data.pages],
  );
  const { fetchNextPage: fetchNext } = query;
  // Stable, so the scroll trigger does not ask again on every render.
  const fetchNextPage = useCallback(() => void fetchNext(), [fetchNext]);
  // Where a new person lands in a paged list is not known here, so both are read again.
  const refresh = () =>
    Promise.all([
      utils.decision.listPhaseInvitees.invalidate({ phaseId }),
      utils.decision.getPhaseInviteeCounts.invalidate(),
    ]);

  const add = trpc.decision.addPhaseInvitee.useMutation({
    onError: (error) => {
      logger.error('Phase invitee add failed', { error });
    },
  });
  const copy = trpc.decision.copyPhaseInvitees.useMutation({
    onSuccess: () => void refresh(),
    onError: (error) => {
      logger.error('Phase invitee copy failed', { error });
      toast.error(t('saveError'));
    },
  });

  return {
    /** The pages loaded so far. */
    people,
    counts: counts ?? EMPTY_COUNTS,
    pagination: {
      fetchNextPage,
      hasNextPage: query.hasNextPage,
      isFetchingNextPage: query.isFetchingNextPage,
    },
    /** Rejects with the server's error. */
    invite: async (email: string) => {
      const added = await add.mutateAsync({ phaseId, email });
      void refresh();
      return added;
    },
    copyFrom: ({
      sourcePhaseId,
      onSuccess,
    }: {
      sourcePhaseId: string;
      onSuccess: (copied: { addedCount: number }) => void;
    }) => copy.mutate({ phaseId, sourcePhaseId }, { onSuccess }),
    isCopying: copy.isPending,
  };
}

/**
 * Each row holds its own writes, so two rows can wait for the server at once.
 * The callbacks run even when the row has left the list.
 */
export function usePhaseInviteeWrites({
  phaseId,
  email,
  status,
  onResent,
  onRemoved,
}: {
  /** The phase's row id. */
  phaseId: string;
  /** Names the invitee, as the server returned it. */
  email: string;
  status: InviteeStatus;
  onResent: () => void;
  onRemoved: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const utils = trpc.useUtils();
  const resendInvite = trpc.decision.resendPhaseInvite.useMutation({
    onSuccess: onResent,
    onError: (error) => {
      logger.error('Phase invite resend failed', { error });
      toast.error(t('resendInviteError'));
    },
  });
  const removeInvitee = trpc.decision.removePhaseInvitee.useMutation({
    onSuccess: () => {
      // Gone from every loaded page before the channel refresh lands, so focus can move off the row at once.
      for (const listed of [undefined, 'invited', 'joined'] as const) {
        utils.decision.listPhaseInvitees.setInfiniteData(
          toListInput(phaseId, listed),
          (current) =>
            current && {
              ...current,
              pages: current.pages.map((page) => ({
                ...page,
                items: page.items.filter(
                  (person) => !isOnInviteList(person) || person.email !== email,
                ),
              })),
            },
        );
      }
      utils.decision.getPhaseInviteeCounts.setData(
        { phaseIds: [phaseId] },
        (current) =>
          current && {
            items: current.items.map((counts) => ({
              ...counts,
              total: Math.max(0, counts.total - 1),
              [status]: Math.max(0, counts[status] - 1),
              inviteeCount: Math.max(0, counts.inviteeCount - 1),
            })),
          },
      );
      void utils.decision.getPhaseInviteeCounts.invalidate();
      onRemoved();
    },
    onError: (error) => {
      logger.error('Phase invitee removal failed', { error });
      toast.error(t('saveError'));
    },
  });

  return {
    resend: () => {
      if (!resendInvite.isPending) {
        resendInvite.mutate({ phaseId, email });
      }
    },
    isResending: resendInvite.isPending,
    remove: () => {
      if (!removeInvitee.isPending) {
        removeInvitee.mutate({ phaseId, email });
      }
    },
    isRemoving: removeInvitee.isPending,
  };
}

/** The counts of each phase, in the order asked. Takes phase row ids of one decision. */
export function usePhaseInviteeCounts(phaseIds: string[]) {
  const [{ items }] = trpc.decision.getPhaseInviteeCounts.useSuspenseQuery({
    phaseIds,
  });

  return items;
}

export const isOnInviteList = (person: PhaseInvitee) =>
  person.source === 'invited';

const EMPTY_COUNTS = { total: 0, invited: 0, joined: 0, inviteeCount: 0 };

// No `status` key when everyone is listed, so the cache key is the one a plain `{ phaseId }` reads.
const toListInput = (phaseId: string, status?: InviteeStatus) =>
  status ? { phaseId, status } : { phaseId };
