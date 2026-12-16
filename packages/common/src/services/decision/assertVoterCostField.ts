import type { DbClient } from '@op/db/client';

import { ValidationError } from '../../utils';
import { resolveVoterBudgetUnit } from './resolveVoterBudgetUnit';
import type { DecisionInstanceData } from './schemas/instanceData';
import { getVoterBudget, getVoterCostField } from './utils/phaseSettings';

type VoterBudgetInstance = {
  instanceData: DecisionInstanceData;
  processId: string | null;
};

// Every phase with a voter budget must charge from a template field that has a unit.
export async function assertVoterCostField(
  instance: VoterBudgetInstance,
): Promise<void> {
  await Promise.all(
    instance.instanceData.phases.map((phase) =>
      assertPhaseVoterCostField({ ...instance, phaseId: phase.phaseId }),
    ),
  );
}

export async function assertPhaseVoterCostField({
  instanceData,
  processId,
  phaseId,
  db,
}: VoterBudgetInstance & { phaseId: string; db?: DbClient }): Promise<void> {
  const phase = instanceData.phases.find(
    (candidate) => candidate.phaseId === phaseId,
  );
  if (!phase || getVoterBudget(phase) === undefined) {
    return;
  }

  const voterCostField = getVoterCostField(phase);
  const unit = await resolveVoterBudgetUnit({
    instance: { instanceData, processId, phases: instanceData.phases },
    phaseId,
    voterCostField,
    db,
  });

  if (!unit) {
    throw new ValidationError(
      `A voter budget charges from "${voterCostField}", which is not a money field or a numeric field with a unit on the proposal template.`,
      { voterCostField: 'Must name a priced field on the proposal template' },
    );
  }
}
