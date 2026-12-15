import { db } from '@op/db/client';
import type { ProcessPhase, Profile } from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import { CommonError, NotFoundError } from '../../utils';
import {
  RUBRIC_FORM_SCHEMA_NAME,
  insertCollectingPhaseForm,
  insertFormSchema,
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
import { resolveInstanceTemplate } from './resolveProposalTemplate';

export const createPhase = async ({
  user,
  processInstanceId,
  name,
  sortOrder,
  data,
}: {
  user: User;
  processInstanceId: string;
  name: string;
  sortOrder: number;
  data?: PhaseData;
}): Promise<{ phase: ProcessPhase; profile: Profile }> => {
  const instance = await db.query.processInstances.findFirst({
    where: { id: processInstanceId },
    columns: { profileId: true, instanceData: true, processId: true },
  });

  if (!instance) {
    throw new NotFoundError('Decision', processInstanceId);
  }

  await assertDecisionAdmin({ user, decisionProfileId: instance.profileId });

  // A phase form is a `decision_form_schemas` row, never a caller's template.
  // The rubric goes to a form row of its own, not to the phase data.
  const {
    proposalTemplate: _proposalTemplate,
    rubricTemplate,
    ...phaseData
  } = data ?? {};
  assertPhaseSchemasCompile({ ...phaseData, rubricTemplate });
  assertPhaseSettings({ data: phaseData, phaseLabel: name });
  assertPhaseEndsOnOrAfterStart({ data: phaseData, phaseLabel: name });

  const instanceTemplate = await resolveInstanceTemplate(instance);

  const { result: created, phases } = await writePhasesWithLock({
    processInstanceId,
    write: async (tx) => {
      const proposalFormSchemaId = await insertCollectingPhaseForm({
        tx,
        processInstanceId,
        phase: phaseData,
        template: instanceTemplate,
      });
      const reviewFormSchemaId = rubricTemplate
        ? await insertFormSchema({
            tx,
            processInstanceId,
            name: RUBRIC_FORM_SCHEMA_NAME,
            schema: rubricTemplate,
          })
        : undefined;

      return insertPhase({
        tx,
        processInstanceId,
        name,
        sortOrder,
        data: phaseData,
        formSchemas: toPhaseFormSchemaLinks({
          proposal: proposalFormSchemaId,
          review: reviewFormSchemaId,
        }),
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
