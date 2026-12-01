'use client';

import { useState } from 'react';

import { type SignInChannel, otherChannel } from './signInChannels';

export interface AccountSettingsValues {
  email: string | null;
  phone: string | null;
  twoStepEnabled: boolean;
}

export interface AccountSettingsActions {
  setChannel: (channel: SignInChannel, value: string) => void;
  removeChannel: (channel: SignInChannel) => void;
  setTwoStepEnabled: (enabled: boolean) => void;
}

export type ParticipationMode = 'name' | 'anonymous';

/** How the user appears in one decision process they joined. */
export interface ProcessPrivacy {
  id: string;
  processName: string;
  organizationName: string;
  /** Shown instead of the user's name while they stay anonymous. */
  participantNumber: string;
  mode: ParticipationMode;
}

interface SettingsMockState extends AccountSettingsValues {
  processes: Array<ProcessPrivacy>;
}

interface SettingsMockActions extends AccountSettingsActions {
  setParticipationMode: (processId: string, mode: ParticipationMode) => void;
}

// TODO: replace with the settings API; nothing is saved and all but the email is a placeholder
const MOCK_PHONE = '+1-555-555-5555';

const MOCK_PROCESSES: Array<ProcessPrivacy> = [
  {
    id: 'our-voice-our-choice',
    processName: 'Our Voice, Our Choice Budget',
    organizationName: 'City of Columbus',
    participantNumber: '483',
    mode: 'anonymous',
  },
  {
    id: 'ai-provider-input',
    processName: 'AI Provider Input Process',
    organizationName: 'One Project',
    participantNumber: '332',
    mode: 'anonymous',
  },
  {
    id: 'cowop-fund',
    processName: '2026 COWOP Fund for Co-ops',
    organizationName: 'COWOP',
    participantNumber: '118',
    mode: 'name',
  },
];

export const useSettingsMockState = (
  initialEmail: string | null,
): SettingsMockState & SettingsMockActions => {
  const [state, setState] = useState<SettingsMockState>(() => ({
    email: initialEmail,
    phone: MOCK_PHONE,
    twoStepEnabled: Boolean(initialEmail),
    processes: MOCK_PROCESSES,
  }));

  const setChannel = (channel: SignInChannel, value: string) =>
    setState((prev) =>
      channel === 'email'
        ? { ...prev, email: value }
        : { ...prev, phone: value },
    );

  const removeChannel = (channel: SignInChannel) =>
    setState((prev) => {
      if (!prev[otherChannel(channel)]) {
        return prev;
      }

      return channel === 'email'
        ? { ...prev, email: null, twoStepEnabled: false }
        : { ...prev, phone: null, twoStepEnabled: false };
    });

  const setTwoStepEnabled = (enabled: boolean) =>
    setState((prev) => ({
      ...prev,
      twoStepEnabled: enabled && Boolean(prev.email && prev.phone),
    }));

  const setParticipationMode = (processId: string, mode: ParticipationMode) =>
    setState((prev) => ({
      ...prev,
      processes: prev.processes.map((process) =>
        process.id === processId ? { ...process, mode } : process,
      ),
    }));

  return {
    ...state,
    setChannel,
    removeChannel,
    setTwoStepEnabled,
    setParticipationMode,
  };
};
