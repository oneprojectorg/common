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

export function usePhaseInvitees({
  processInstanceId,
  phaseId,
}: {
  processInstanceId: string;
  phaseId: string;
}) {
  const key = `${processInstanceId}:${phaseId}`;
  const people = usePhaseInviteesStore(
    (state) => state.phases[key] ?? NO_PEOPLE,
  );
  const update = usePhaseInviteesStore((state) => state.update);

  return {
    ...people,
    setInviteOnly: (isInviteOnly: boolean) =>
      update(key, (current) => ({ ...current, isInviteOnly })),
  };
}
