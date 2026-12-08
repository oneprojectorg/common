import type { DbClient } from '@op/db/client';
import type { AmountUnit } from '@op/types/amountUnit';

import { getVoterBudgetUnit } from './fieldUnit';
import {
  type ProposalTemplateInstance,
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
  db,
}: {
  instance: ProposalTemplateInstance & {
    phases: readonly PhaseInstanceData[];
  };
  phaseId: string;
  voterCostField: string;
  db?: DbClient;
}): Promise<AmountUnit | undefined> {
  const phase = assertInstancePhase({ instance, phaseId });
  const searched = [phase, ...getPreviousPhases(instance, phaseId).reverse()];
  const forms = await getFormSchemaTemplates(
    [...new Set(searched.flatMap(({ formSchemaId }) => formSchemaId ?? []))],
    db,
  );

  const fromPhases = getVoterBudgetUnit({
    templates: searched.map(({ formSchemaId, proposalTemplate }) =>
      formSchemaId ? forms.get(formSchemaId) : proposalTemplate,
    ),
    voterCostField,
  });

  if (fromPhases) {
    return fromPhases;
  }

  const instanceTemplate = await resolveProposalTemplate(
    instance.instanceData,
    instance.processId,
    null,
  );

  return getVoterBudgetUnit({ templates: [instanceTemplate], voterCostField });
}
