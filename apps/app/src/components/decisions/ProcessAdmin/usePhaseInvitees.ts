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
  const getInvitees = (id: string) => phases[keyOf(id)]?.invitees ?? [];

  const add = (
    newcomers: Pick<PhaseInvitee, 'email' | 'name' | 'profile'>[],
  ) => {
    const at = new Date().toISOString();
    update(key, (current) => {
      const known = new Set(current.invitees.map((invitee) => invitee.email));
      const added = newcomers
        .map((person) => ({
          ...person,
          email: person.email.toLowerCase(),
          status: 'invited' as const,
          at,
        }))
        .filter((person) => !known.has(person.email));
      return { ...current, invitees: [...current.invitees, ...added] };
    });
  };

  return {
    ...people,
    getInvitees,
    setInviteOnly: (isInviteOnly: boolean) =>
      update(key, (current) => ({ ...current, isInviteOnly })),
    invite: (person: Pick<PhaseInvitee, 'email' | 'name' | 'profile'>) =>
      add([person]),
    copyFrom: (sourcePhaseId: string) =>
      add(
        getInvitees(sourcePhaseId).map(({ email, name, profile }) => ({
          email,
          name,
          profile,
        })),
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
