'use client';

import { isTRPCClientError, trpc } from '@op/api/client';
import type { DecisionPhase, PhaseInvitee } from '@op/api/encoders';
import { NO_ACCOUNT_ERROR_CODE } from '@op/common/client';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';
import { useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { getPhaseSaveScope, useStoreSavedPhase } from './useSavePhase';

export type PhaseInviteOnlyState = ReturnType<typeof usePhaseInviteOnly>;

export type PhaseInviteesState = ReturnType<typeof usePhaseInvitees>;

/** Whether the server refused an address because no account uses it; the client types `error.data` as `object`. */
export const isNoAccountError = (error: unknown) =>
  isTRPCClientError(error) &&
  !!error.data &&
  'errorCode' in error.data &&
  error.data.errorCode === NO_ACCOUNT_ERROR_CODE;

/**
 * Whether only a phase's invitees take part in it. A switch saves at once and on its own, outside the
 * buffered phase draft: it never marks the page unsaved, and unsaved edits stay as they are.
 */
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
  // A phase not saved yet has no row to hold the flag or any invitees.
  const rowId = phase.id;

  return {
    isInviteOnly: rowId !== null && (requested ?? phase.inviteOnly ?? false),
    /** A switch is waiting for the server, so the flag shown is not confirmed yet. */
    isSaving: requested !== null,
    setInviteOnly: (inviteOnly: boolean) => {
      if (rowId === null) {
        return;
      }
      setRequested(inviteOnly);
      save.mutate(
        { phaseId: rowId, data: { inviteOnly } },
        // Only the latest switch runs this, so an earlier save cannot end the wait of a later one.
        { onSettled: () => setRequested(null) },
      );
    },
  };
}

/** The invitees of a saved phase and the writes to its list. Suspends on the list. `phaseId` is the phase's row id. */
export function usePhaseInvitees(phaseId: string) {
  const t = useTranslations('decisions.processAdmin');
  const invitees = usePhaseInviteeList(phaseId);
  const setInvitees = useSetPhaseInvitees(phaseId);

  const add = trpc.decision.addPhaseInvitee.useMutation({
    // Shown before the channel refresh lands, so the picker stops offering the address at once.
    onSuccess: (added) =>
      setInvitees((current) => [
        ...current.filter(
          (invitee) => invitee.profileUserId !== added.profileUserId,
        ),
        added,
      ]),
    // The invite dialog shows the failure. An address with no account is the admin's to correct.
    onError: (error) => {
      if (!isNoAccountError(error)) {
        logger.error('Phase invitee add failed', { error });
      }
    },
  });
  const copy = trpc.decision.copyPhaseInvitees.useMutation({
    onError: (error) => {
      logger.error('Phase invitee copy failed', { error });
      toast.error(t('saveError'));
    },
  });

  return {
    invitees,
    /** Rejects with the server's error. */
    invite: (email: string) => add.mutateAsync({ phaseId, email }),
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
 * The writes to one invitee. Each row holds its own, so two rows can wait for the server at once, and
 * a write in flight ignores a second request. The callbacks run even when the row has left the list.
 */
export function usePhaseInviteeWrites({
  phaseId,
  profileUserId,
  onResent,
  onRemoved,
}: {
  /** The phase's row id. */
  phaseId: string;
  profileUserId: string;
  onResent: () => void;
  onRemoved: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const setInvitees = useSetPhaseInvitees(phaseId);
  const resendInvite = trpc.decision.resendPhaseInvite.useMutation({
    onSuccess: onResent,
    onError: (error) => {
      logger.error('Phase invite resend failed', { error });
      toast.error(t('resendInviteError'));
    },
  });
  const removeInvitee = trpc.decision.removePhaseInvitee.useMutation({
    onSuccess: () => {
      // Gone before the channel refresh lands, so focus can move off the row at once.
      setInvitees((current) =>
        current.filter((invitee) => invitee.profileUserId !== profileUserId),
      );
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
        resendInvite.mutate({ phaseId, profileUserId });
      }
    },
    isResending: resendInvite.isPending,
    remove: () => {
      if (!removeInvitee.isPending) {
        removeInvitee.mutate({ phaseId, profileUserId });
      }
    },
    isRemoving: removeInvitee.isPending,
  };
}

/** The invitees of a saved phase, with none of the writes. Suspends on the list. `phaseId` is the phase's row id. */
export function usePhaseInviteeList(phaseId: string): PhaseInvitee[] {
  const [{ items }] = trpc.decision.listPhaseInvitees.useSuspenseQuery({
    phaseId,
  });

  return items;
}

/** How many invitees a saved phase has. Suspends on the list it shares with {@link usePhaseInvitees}. */
export function usePhaseInviteeCount(phaseId: string): number {
  return usePhaseInviteeList(phaseId).length;
}

/** How many invitees each phase has, in the order given. Takes phase row ids. */
export function usePhaseInviteeCounts(phaseIds: string[]): number[] {
  const [lists] = trpc.useSuspenseQueries((queries) =>
    phaseIds.map((phaseId) => queries.decision.listPhaseInvitees({ phaseId })),
  );

  return lists.map((list) => list.items.length);
}

function useSetPhaseInvitees(phaseId: string) {
  const utils = trpc.useUtils();

  return (change: (current: PhaseInvitee[]) => PhaseInvitee[]) =>
    utils.decision.listPhaseInvitees.setData(
      { phaseId },
      (current) => current && { ...current, items: change(current.items) },
    );
}
