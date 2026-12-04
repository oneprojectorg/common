import type { ProcessInstance } from '@op/db/schema';
import type { AmountUnit } from '@op/types/amountUnit';

import { getFieldUnit } from './fieldUnit';
import {
  getFormSchemaTemplates,
  resolveProposalTemplate,
} from './resolveProposalTemplate';
import type { PhaseInstanceData } from './schemas/instanceData';
import { assertInstancePhase } from './utils/instance';
import { getPreviousPhases } from './utils/phaseOrder';

// The nearest form back from `phaseId` that prices the field wins; the instance template is the last resort.
export async function resolveVoterBudgetUnit({
  instance,
  phaseId,
  voterCostField,
}: {
  instance: Pick<ProcessInstance, 'instanceData' | 'processId'> & {
    phases: readonly PhaseInstanceData[];
  };
  phaseId: string;
  voterCostField: string;
}): Promise<AmountUnit | undefined> {
  const phase = assertInstancePhase({ instance, phaseId });
  const searched = [phase, ...getPreviousPhases(instance, phaseId).reverse()];
  const forms = await getFormSchemaTemplates([
    ...new Set(searched.flatMap(({ formSchemaId }) => formSchemaId ?? [])),
  ]);

  for (const { formSchemaId, proposalTemplate } of searched) {
    const template = formSchemaId ? forms.get(formSchemaId) : proposalTemplate;
    const unit = getFieldUnit(template?.properties?.[voterCostField]);

    if (unit) {
      return unit;
    }
  }

  const instanceTemplate = await resolveProposalTemplate(
    instance.instanceData,
    instance.processId,
    null,
  );

  return getFieldUnit(instanceTemplate?.properties?.[voterCostField]);
}
