import { db } from '@op/db/client';
import type { ProcessPhase, Profile } from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import { CommonError, NotFoundError } from '../../utils';
import {
  insertCollectingPhaseForm,
  toPhaseFormSchemaLinks,
} from './phaseFormSchemas';
import {
  type PhaseData,
  assertDecisionAdmin,
  assertPhaseEndsOnOrAfterStart,
  assertPhaseSchemasCompile,
  assertPhaseSettings,
  insertPhase,
} from './phaseHelpers';
import { writePhasesWithLock } from './phaseWrites';
import { resolveLegacyInstanceFormSchema } from './resolveProposalFormSchema';

export const createPhase = async ({
  user,
  processInstanceId,
  name,
  sortOrder,
  data,
  proposalTitleLabel,
}: {
  user: User;
  processInstanceId: string;
  name: string;
  sortOrder: number;
  // The title name of the phase's new proposal form, in the creator's language.
  proposalTitleLabel?: string;
  // A phase's forms are `decision_form_schemas` rows, never phase data.
  data?: Omit<PhaseData, 'reviewFormSchema'>;
}): Promise<{ phase: ProcessPhase; profile: Profile }> => {
  const instance = await db.query.processInstances.findFirst({
    where: { id: processInstanceId },
    columns: { profileId: true, instanceData: true, processId: true },
  });

  if (!instance) {
    throw new NotFoundError('Decision', processInstanceId);
  }

  await assertDecisionAdmin({ user, decisionProfileId: instance.profileId });

  const phaseData = data ?? {};
  assertPhaseSchemasCompile(phaseData);
  assertPhaseSettings({ data: phaseData, phaseLabel: name });
  assertPhaseEndsOnOrAfterStart({ data: phaseData, phaseLabel: name });

  const instanceFormSchema = await resolveLegacyInstanceFormSchema(instance);

  const { result: created, phases } = await writePhasesWithLock({
    processInstanceId,
    write: async (tx) => {
      const proposalFormSchemaId = await insertCollectingPhaseForm({
        tx,
        processInstanceId,
        phase: phaseData,
        formSchema: instanceFormSchema,
        titleLabel: proposalTitleLabel,
      });

      return insertPhase({
        tx,
        processInstanceId,
        name,
        sortOrder,
        data: phaseData,
        formSchemas: toPhaseFormSchemaLinks({ proposal: proposalFormSchemaId }),
      });
    },
  });
  const placed = phases.find(({ id }) => id === created.phase.id);
  if (!placed) {
    throw new CommonError(`Phase ${created.phase.id} is missing after insert`);
  }

  return {
    ...created,
    phase: { ...created.phase, sortOrder: placed.sortOrder },
  };
};
