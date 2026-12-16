import type { DbClient } from '@op/db/client';
import type { AmountUnit } from '@op/types/amountUnit';

import { getVoterBudgetUnit } from './fieldUnit';
import {
  type ProposalTemplateInstance,
  getFormSchemaTemplates,
  resolveInstanceTemplate,
} from './resolveProposalTemplate';
import type { PhaseInstanceData } from './schemas/instanceData';
import { getPhaseFormSchemaId } from './utils/getPhaseFormSchemaId';
import { assertInstancePhase } from './utils/instance';
import { getPhaseThenPreviousPhases } from './utils/phaseOrder';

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
  assertInstancePhase({ instance, phaseId });
  const searched = getPhaseThenPreviousPhases({
    source: instance,
    phaseId,
  }).map((phase) => ({
    formSchemaId: getPhaseFormSchemaId({ phase, type: 'proposal' }),
    proposalTemplate: phase.proposalTemplate,
  }));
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

  const instanceTemplate = await resolveInstanceTemplate(instance, db);

  return getVoterBudgetUnit({ templates: [instanceTemplate], voterCostField });
}
