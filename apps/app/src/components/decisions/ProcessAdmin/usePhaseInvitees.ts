'use client';

import { trpc } from '@op/api/client';
import type { DecisionPhase, PhaseInvitee } from '@op/api/encoders';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';
import { type ReactNode, createElement, useMemo, useState } from 'react';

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
    isInviteOnly: phase.id !== null && (requested ?? phase.inviteOnly ?? false),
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

/** Suspends on the list. `phaseId` is the phase's row id. */
export function usePhaseInvitees(phaseId: string) {
  const t = useTranslations('decisions.processAdmin');
  const people = usePhaseInviteeList(phaseId);
  const invitees = useMemo(() => people.filter(isOnInviteList), [people]);
  const setInvitees = useSetPhaseInvitees(phaseId);

  const add = trpc.decision.addPhaseInvitee.useMutation({
    // Shown before the channel refresh lands, so the picker stops offering the address at once.
    onSuccess: (added) =>
      setInvitees((current) => {
        const email = added.email.toLowerCase();
        // The list names a person once: an invitee takes the place of their member row.
        const others = current.filter(
          (person) => person.email.toLowerCase() !== email,
        );
        return [
          ...others.filter(isOnInviteList),
          added,
          ...others.filter((person) => !isOnInviteList(person)),
        ];
      }),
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
    /** The people on the invite list, without the members who take part through their role. */
    invitees,
    /**
     * Rejects with the server's error. The caller shows the failure while `isStatusShown` answers
     * true; after that a toast does, so a failure that lands when the dialog has closed still reaches the admin.
     */
    invite: ({
      email,
      name,
      isStatusShown,
    }: {
      email: string;
      name: string;
      isStatusShown: () => boolean;
    }) =>
      add.mutateAsync({ phaseId, email }).catch((error: unknown) => {
        if (!isStatusShown()) {
          toast.error(t.rich('inviteeAddError', { name, bdi }));
        }
        throw error;
      }),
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
        current.filter(
          (person) => !isOnInviteList(person) || person.email !== email,
        ),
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

/** Suspends on the list: the invitees, then the members who take part through their role. `phaseId` is the phase's row id. */
export function usePhaseInviteeList(phaseId: string): PhaseInvitee[] {
  const [{ items }] = trpc.decision.listPhaseInvitees.useSuspenseQuery({
    phaseId,
  });

  return items;
}

/** How many people are on each phase's invite list. Takes phase row ids. */
export function usePhaseInviteeCounts(phaseIds: string[]): number[] {
  const [lists] = trpc.useSuspenseQueries((queries) =>
    phaseIds.map((phaseId) => queries.decision.listPhaseInvitees({ phaseId })),
  );

  return lists.map((list) => list.items.filter(isOnInviteList).length);
}

export const isOnInviteList = (person: PhaseInvitee) =>
  person.source === 'invited';

function useSetPhaseInvitees(phaseId: string) {
  const utils = trpc.useUtils();

  return (change: (current: PhaseInvitee[]) => PhaseInvitee[]) =>
    utils.decision.listPhaseInvitees.setData(
      { phaseId },
      (current) => current && { ...current, items: change(current.items) },
    );
}

const bdi = (chunks: ReactNode) => createElement('bdi', null, chunks);
