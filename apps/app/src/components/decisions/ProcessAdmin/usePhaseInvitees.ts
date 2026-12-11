'use client';

import { trpc } from '@op/api/client';
import type {
  DecisionPhase,
  PhaseInvitee,
  PhaseInviteeCounts,
} from '@op/api/encoders';
import { nextCursor, phaseInviteeSchema } from '@op/common/client';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';
import { useMemo, useState } from 'react';
import { create } from 'zustand';

import { useTranslations } from '@/lib/i18n';

import { getPhaseSaveScope, useStoreSavedPhase } from './useSavePhase';

export type PhaseInviteOnlyState = ReturnType<typeof usePhaseInviteOnly>;

export type PhaseInviteesState = ReturnType<typeof usePhaseInvitees>;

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

/**
 * The phases whose invite list changed since their last save, by row id. Kept
 * outside the page so the change still asks for a save after a visit elsewhere.
 */
export const usePhaseListChangeStore = create<{
  changed: Record<string, boolean>;
  setChanged: (phaseId: string, isChanged: boolean) => void;
}>((set) => ({
  changed: {},
  setChanged: (phaseId, isChanged) =>
    set((state) => ({ changed: { ...state.changed, [phaseId]: isChanged } })),
}));

/** The invites of a live phase that wait for the phase's save, and the write that sends them. */
export function usePhaseInviteSend({
  phaseId,
  enabled,
}: {
  /** The phase's row id. */
  phaseId: string | null;
  enabled: boolean;
}) {
  const t = useTranslations('decisions.processAdmin');
  // Not a suspense query: the page does not wait for the count. The tab's count reads the same key.
  const { data: unsentCount } = trpc.decision.getPhaseInviteeCounts.useQuery(
    { phaseIds: phaseId ? [phaseId] : [] },
    {
      enabled: enabled && phaseId !== null,
      select: ({ items }) => items[0]?.added,
    },
  );
  const isListChanged = usePhaseListChangeStore(
    (state) => phaseId !== null && state.changed[phaseId] === true,
  );
  const setListChanged = usePhaseListChangeStore((state) => state.setChanged);
  // The channels of the write read the list and the counts again.
  const send = trpc.decision.sendPhaseInvites.useMutation({
    onSuccess: ({ invitedCount }, sent) => {
      setListChanged(sent.phaseId, false);
      if (invitedCount > 0) {
        toast.success(t('invitesSentStatus', { count: invitedCount }));
      }
    },
    onError: (error) => {
      logger.error('Phase invite send failed', { error });
      toast.error(t('invitesSendError'));
    },
  });

  return {
    /** The people added to the list whose invite has not been sent. Undefined until the count is read. */
    unsentCount: enabled ? unsentCount : 0,
    /** The list changed since the last save. Known at once, before the count is read again. */
    isListChanged: enabled && isListChanged,
    send: () => {
      if (phaseId && !send.isPending) {
        send.mutate({ phaseId });
      }
    },
    isSending: send.isPending,
  };
}

/** Suspends on the first page and the counts. `phaseId` is the phase's row id. */
export function usePhaseInvitees(phaseId: string, status?: InviteeStatus) {
  const t = useTranslations('decisions.processAdmin');
  const utils = trpc.useUtils();
  const listInput = { phaseId, status };
  // Started here, so the list is not asked for only after the counts have come.
  trpc.decision.listPhaseInvitees.usePrefetchInfiniteQuery(listInput, {});
  const counts = usePhaseInviteeCount(phaseId);
  const [data, query] =
    trpc.decision.listPhaseInvitees.useSuspenseInfiniteQuery(listInput, {
      getNextPageParam: nextCursor,
    });
  const people = useMemo(
    () => data.pages.flatMap((page) => page.items),
    [data.pages],
  );
  // The unfiltered pages too: a filter hides people who are on the list.
  const unfiltered = status
    ? utils.decision.listPhaseInvitees.getInfiniteData({ phaseId })
    : undefined;
  const loadedEmails = useMemo(
    () =>
      new Set(
        [
          ...people,
          ...(unfiltered?.pages ?? []).flatMap((page) => page.items),
        ].map((person) => person.email.toLowerCase()),
      ),
    [people, unfiltered],
  );

  const setListChanged = usePhaseListChangeStore((state) => state.setChanged);
  // The channels of both writes read the list and the counts again.
  const add = trpc.decision.addPhaseInvitee.useMutation({
    onError: (error) => {
      logger.error('Phase invitee add failed', { error });
    },
  });
  const copy = trpc.decision.copyPhaseInvitees.useMutation({
    onError: (error) => {
      logger.error('Phase invitee copy failed', { error });
      toast.error(t('saveError'));
    },
  });

  return {
    /** The pages loaded so far. */
    people,
    /** Best effort: only the loaded pages are known. The server skips anyone already listed. */
    loadedEmails,
    counts,
    pagination: {
      fetchNextPage: query.fetchNextPage,
      hasNextPage: query.hasNextPage,
      isFetchingNextPage: query.isFetchingNextPage,
      /** The next page failed. The pages before it stay. */
      isError: query.isFetchNextPageError,
    },
    /** Rejects with the server's error. */
    invite: async (email: string) => {
      const invitee = await add.mutateAsync({ phaseId, email });
      setListChanged(phaseId, true);
      return invitee;
    },
    copyFrom: ({
      sourcePhaseId,
      onSuccess,
    }: {
      sourcePhaseId: string;
      onSuccess: (copied: { addedCount: number }) => void;
    }) =>
      copy.mutate(
        { phaseId, sourcePhaseId },
        {
          onSuccess: (copied) => {
            if (copied.addedCount > 0) {
              setListChanged(phaseId, true);
            }
            onSuccess(copied);
          },
        },
      ),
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
  onResent,
  onRemoved,
}: {
  /** The phase's row id. */
  phaseId: string;
  /** Names the invitee, as the server returned it. */
  email: string;
  onResent: () => void;
  onRemoved: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const utils = trpc.useUtils();
  const setListChanged = usePhaseListChangeStore((state) => state.setChanged);
  const resendInvite = trpc.decision.resendPhaseInvite.useMutation({
    onSuccess: onResent,
    onError: (error) => {
      logger.error('Phase invite resend failed', { error });
      toast.error(t('resendInviteError'));
    },
  });
  const removeInvitee = trpc.decision.removePhaseInvitee.useMutation({
    onSuccess: () => {
      setListChanged(phaseId, true);
      // Gone from every loaded page before the channel refresh lands, so focus can move off the row at once.
      for (const status of [undefined, ...INVITEE_STATUSES]) {
        utils.decision.listPhaseInvitees.setInfiniteData(
          { phaseId, status },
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

/** The counts of one phase. Takes its row id. */
export function usePhaseInviteeCount(phaseId: string): PhaseInviteeCounts {
  const [counts] = usePhaseInviteeCounts([phaseId]);

  return (
    counts ?? {
      phaseId,
      total: 0,
      added: 0,
      invited: 0,
      joined: 0,
      inviteeCount: 0,
    }
  );
}

export const isOnInviteList = (person: PhaseInvitee) =>
  person.source === 'invited';

export const INVITEE_STATUSES = phaseInviteeSchema.shape.status.options;

type InviteeStatus = (typeof INVITEE_STATUSES)[number];
