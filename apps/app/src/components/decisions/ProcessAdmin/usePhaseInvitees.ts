'use client';

import type { ComponentProps } from 'react';
import { create } from 'zustand';

import type { ProfileAvatar } from '@/components/ProfileAvatar';

export type InviteeStatus = 'invited' | 'joined' | 'done';

export interface PhaseInvitee {
  /** Lowercased; one row per address. */
  email: string;
  name?: string;
  profile?: ComponentProps<typeof ProfileAvatar>['profile'];
  status: InviteeStatus;
  /** When the current status was reached, as an ISO string. */
  at: string;
}

interface PhasePeople {
  isInviteOnly: boolean;
  invitees: PhaseInvitee[];
}

const NO_PEOPLE: PhasePeople = { isInviteOnly: false, invitees: [] };

// Unhooked: phase invitees have no server storage yet (ADR 0021), so this in-memory store stands in until one is ruled.
export const usePhaseInviteesStore = create<{
  phases: Record<string, PhasePeople>;
  update: (key: string, change: (people: PhasePeople) => PhasePeople) => void;
}>()((set) => ({
  phases: {},
  update: (key, change) =>
    set((state) => ({
      phases: {
        ...state.phases,
        [key]: change(state.phases[key] ?? NO_PEOPLE),
      },
    })),
}));

export type PhaseInviteesState = ReturnType<typeof usePhaseInvitees>;

export function usePhaseInvitees({
  processInstanceId,
  phaseId,
}: {
  processInstanceId: string;
  phaseId: string;
}) {
  const keyOf = (id: string) => `${processInstanceId}:${id}`;
  const key = keyOf(phaseId);
  const phases = usePhaseInviteesStore((state) => state.phases);
  const update = usePhaseInviteesStore((state) => state.update);
  const people = phases[key] ?? NO_PEOPLE;
  const getPeople = (id: string) => phases[keyOf(id)] ?? NO_PEOPLE;

  const add = (
    newcomers: Pick<PhaseInvitee, 'email' | 'name' | 'profile'>[],
  ): number => {
    const at = new Date().toISOString();
    let addedCount = 0;
    update(key, (current) => {
      const known = new Set(current.invitees.map((invitee) => invitee.email));
      const added = newcomers.flatMap((person) => {
        const email = person.email.toLowerCase();
        if (known.has(email)) {
          return [];
        }
        known.add(email);
        return [{ ...person, email, status: 'invited' as const, at }];
      });
      addedCount = added.length;
      return { ...current, invitees: [...current.invitees, ...added] };
    });
    return addedCount;
  };

  return {
    ...people,
    getPeople,
    setInviteOnly: (isInviteOnly: boolean) =>
      update(key, (current) => ({ ...current, isInviteOnly })),
    invite: (person: Pick<PhaseInvitee, 'email' | 'name' | 'profile'>) => {
      add([person]);
    },
    copyFrom: (sourcePhaseId: string) =>
      add(
        usePhaseInviteesStore.getState().phases[keyOf(sourcePhaseId)]
          ?.invitees ?? [],
      ),
    resend: (email: string) =>
      update(key, (current) => ({
        ...current,
        invitees: current.invitees.map((invitee) =>
          invitee.email === email
            ? { ...invitee, at: new Date().toISOString() }
            : invitee,
        ),
      })),
    remove: (email: string) =>
      update(key, (current) => ({
        ...current,
        invitees: current.invitees.filter((invitee) => invitee.email !== email),
      })),
  };
}
