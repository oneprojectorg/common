'use client';

import { useProcessAdminDecision } from './useProcessAdminDecision';

/** Whether the viewer may manage this process: edit it, set up its phases, launch it. */
export function useCanManageProcess(slug: string) {
  const [decisionProfile] = useProcessAdminDecision(slug);

  return decisionProfile.processInstance.access?.admin === true;
}
