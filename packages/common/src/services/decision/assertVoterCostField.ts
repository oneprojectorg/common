import { ValidationError } from '../../utils';
import { getFieldUnit } from './fieldUnit';
import { resolveProposalTemplate } from './resolveProposalTemplate';
import type {
  DecisionInstanceData,
  PhaseInstanceData,
} from './schemas/instanceData';
import { usesBudgetBlock } from './selectionPipeline/usesBudgetBlock';
import { getVoterCostField, getVoterBudget } from './utils/phaseSettings';

/**
 * Every phase that prices proposals, for a voter budget or for a selection
 * pipeline's budget block, must price them from a template field with a unit.
 * Without one a ballot cannot be charged and the phase cannot be advanced.
 */
export async function assertVoterCostField({
  instanceData,
  processId,
}: {
  instanceData: DecisionInstanceData;
  processId: string | null;
}): Promise<void> {
  const pricing = instanceData.phases.filter(
    (phase) => getVoterBudget(phase) !== undefined || hasBudgetBlock(phase),
  );

  if (pricing.length === 0) {
    return;
  }

  const template = await resolveProposalTemplate(instanceData, processId);

  for (const phase of pricing) {
    const voterCostField = getVoterCostField(phase);

    if (!getFieldUnit(template?.properties?.[voterCostField])) {
      throw new ValidationError(
        `${getVoterBudget(phase) !== undefined ? 'A voter budget charges' : 'The selection budget counts costs'} from "${voterCostField}", which is not a money field or a numeric field with a unit on the proposal template.`,
        { voterCostField: 'Must name a priced field on the proposal template' },
      );
    }
  }
}

const hasBudgetBlock = (phase: PhaseInstanceData): boolean =>
  phase.selectionPipeline !== undefined &&
  usesBudgetBlock(phase.selectionPipeline.blocks);
