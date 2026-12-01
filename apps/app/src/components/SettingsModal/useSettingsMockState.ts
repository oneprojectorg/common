'use client';

import { useState } from 'react';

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

interface SettingsMockState {
  twoStepEnabled: boolean;
  processes: Array<ProcessPrivacy>;
}

interface SettingsMockActions {
  setTwoStepEnabled: (enabled: boolean) => void;
  setParticipationMode: (processId: string, mode: ParticipationMode) => void;
}

// TODO: replace with the settings API; nothing is saved and all is a placeholder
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

export const useSettingsMockState = (): SettingsMockState &
  SettingsMockActions => {
  const [state, setState] = useState<SettingsMockState>(() => ({
    // Off until a backend stores the setting: showing it on would claim a
    // protection that does not exist.
    twoStepEnabled: false,
    processes: MOCK_PROCESSES,
  }));

  const setTwoStepEnabled = (enabled: boolean) =>
    setState((prev) => ({ ...prev, twoStepEnabled: enabled }));

  const setParticipationMode = (processId: string, mode: ParticipationMode) =>
    setState((prev) => ({
      ...prev,
      processes: prev.processes.map((process) =>
        process.id === processId ? { ...process, mode } : process,
      ),
    }));

  return {
    ...state,
    setTwoStepEnabled,
    setParticipationMode,
  };
};
