import { ValidationError } from '../../utils';
import { resolveVoterBudgetUnit } from './resolveVoterBudgetUnit';
import type { DecisionInstanceData } from './schemas/instanceData';
import { getVoterCostField, getVoterBudget } from './utils/phaseSettings';

// Every phase with a voter budget must charge from a template field that has a unit.
// `phaseId` limits the check to that phase.
export async function assertVoterCostField({
  instanceData,
  processId,
  phaseId,
}: {
  instanceData: DecisionInstanceData;
  processId: string | null;
  phaseId?: string;
}): Promise<void> {
  const instance = { instanceData, processId, phases: instanceData.phases };
  const capped = instanceData.phases.filter(
    (phase) =>
      (phaseId === undefined || phase.phaseId === phaseId) &&
      getVoterBudget(phase) !== undefined,
  );

  const checks = await Promise.all(
    capped.map(async (phase) => {
      const voterCostField = getVoterCostField(phase);
      const unit = await resolveVoterBudgetUnit({
        instance,
        phaseId: phase.phaseId,
        voterCostField,
      });

      return { voterCostField, unit };
    }),
  );

  for (const { voterCostField, unit } of checks) {
    if (!unit) {
      throw new ValidationError(
        `A voter budget charges from "${voterCostField}", which is not a money field or a numeric field with a unit on the proposal template.`,
        { voterCostField: 'Must name a priced field on the proposal template' },
      );
    }
  }
}
