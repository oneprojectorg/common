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
  const formSchemaIds = [
    ...new Set(
      getPhaseThenPreviousPhases({ source: instance, phaseId }).flatMap(
        (phase) => getPhaseFormSchemaId({ phase, type: 'proposal' }) ?? [],
      ),
    ),
  ];
  const forms = await getFormSchemaTemplates(formSchemaIds, db);

  const fromPhases = getVoterBudgetUnit({
    templates: formSchemaIds.map((formSchemaId) => forms.get(formSchemaId)),
    voterCostField,
  });

  if (fromPhases) {
    return fromPhases;
  }

  const instanceTemplate = await resolveInstanceTemplate(instance, db);

  return getVoterBudgetUnit({ templates: [instanceTemplate], voterCostField });
}
