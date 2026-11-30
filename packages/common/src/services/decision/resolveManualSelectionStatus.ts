import { db } from '@op/db/client';
import type { DbClient } from '@op/db/client';

import { isLegacyInstanceData } from './isLegacyInstance';

export type InstanceForStatusResolution = {
  id: string;
  instanceData: unknown;
  currentStateId: string | null;
  phases: readonly { phaseId: string }[];
};

export type ManualSelectionStatus = (
  | { selectionsAreConfirmed: true }
  | { selectionsAreConfirmed: false; previousPhaseId: string }
) & {
  /**
   * The transition that entered the current phase, or null when none did.
   * A revert deletes it and a re-advance writes a new one, so it names one
   * visit to the phase.
   */
  inboundTransitionId: string | null;
};

const NO_INBOUND_TRANSITION: ManualSelectionStatus = {
  selectionsAreConfirmed: true,
  inboundTransitionId: null,
};

/**
 * Is the current phase's inbound transition still awaiting a manual selection?
 *
 * `selectionsAreConfirmed: false` means the UI should prompt an admin to pick
 * proposals — the inbound transition has no `selectionConfirmedAt`. Any other
 * shape (legacy instance, initial phase, confirmed selection) resolves to
 * `true`.
 */
export async function resolveManualSelectionStatus({
  instance,
  dbClient = db,
}: {
  instance: InstanceForStatusResolution;
  dbClient?: DbClient;
}): Promise<ManualSelectionStatus> {
  if (isLegacyInstanceData(instance.instanceData)) {
    return NO_INBOUND_TRANSITION;
  }

  const currentStateId = instance.currentStateId;
  if (!currentStateId) {
    return NO_INBOUND_TRANSITION;
  }

  const { phases } = instance;
  if (phases.length === 0) {
    return NO_INBOUND_TRANSITION;
  }

  const currentPhaseIndex = phases.findIndex(
    (p) => p.phaseId === currentStateId,
  );
  if (currentPhaseIndex <= 0) {
    return NO_INBOUND_TRANSITION;
  }

  const previousPhase = phases[currentPhaseIndex - 1];
  if (!previousPhase) {
    return NO_INBOUND_TRANSITION;
  }

  const latestRow = await dbClient.query.stateTransitionHistory.findFirst({
    where: { processInstanceId: instance.id },
    orderBy: { transitionedAt: 'desc' },
    columns: {
      id: true,
      toStateId: true,
      selectionConfirmedAt: true,
    },
  });

  if (!latestRow || latestRow.toStateId !== currentStateId) {
    return NO_INBOUND_TRANSITION;
  }
  const inboundTransitionId = latestRow.id;

  if (latestRow.selectionConfirmedAt !== null) {
    return { selectionsAreConfirmed: true, inboundTransitionId };
  }

  return {
    selectionsAreConfirmed: false,
    previousPhaseId: previousPhase.phaseId,
    inboundTransitionId,
  };
}
