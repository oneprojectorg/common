import type { DbClient } from '@op/db/client';
import type { AmountUnit } from '@op/types/amountUnit';

import { getVoterBudgetUnit } from './fieldUnit';
import {
  type LegacyFormSchemaSource,
  getFormJsonSchemas,
  resolveLegacyInstanceFormSchema,
} from './resolveProposalFormSchema';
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
  instance: LegacyFormSchemaSource & {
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
  const forms = await getFormJsonSchemas(formSchemaIds, db);

  const fromPhases = getVoterBudgetUnit({
    formSchemas: formSchemaIds.map((formSchemaId) => forms.get(formSchemaId)),
    voterCostField,
  });

  if (fromPhases) {
    return fromPhases;
  }

  const instanceFormSchema = await resolveLegacyInstanceFormSchema(
    instance,
    db,
  );

  return getVoterBudgetUnit({
    formSchemas: [instanceFormSchema],
    voterCostField,
  });
}
