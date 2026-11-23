import { type TransactionType, and, eq, sql } from '@op/db/client';
import {
  type ProcessPhase,
  ProcessStatus,
  type Profile,
  formSchemas,
  processPhases,
  profiles,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import {
  CommonError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../utils';
import {
  type PhaseData,
  type ProcessPhaseWithProfile,
  assertPhaseSchemasCompile,
  assertPhaseSettings,
  getPhaseAsDecisionAdmin,
  readPhaseSettings,
} from './phaseHelpers';
import { writePhasesWithLock } from './phaseWrites';
import type { PhaseOverride } from './schemas/instanceData';
import type { PhaseFormSchemaInput } from './schemas/phaseFormSchemas';
import type { ProposalTemplateSchema } from './types';
import { PROPOSAL_TITLE_FIELD } from './utils/phaseReadiness';

type ClearablePhaseField = 'headline' | 'rubricTemplate' | 'proposalTemplate';

const PHASE_FORM_SCHEMA_NAME = 'Proposal';

// `null` on a clearable field deletes the stored key.
export type PhaseDataUpdate = Omit<PhaseOverride, 'phaseId' | 'name'> &
  Pick<PhaseData, 'settingsSchema' | 'selectionPipeline'> & {
    proposalTemplate?: ProposalTemplateSchema | null;
    formSchemas?: PhaseFormSchemaInput[];
  };

export const updatePhase = async ({
  user,
  phaseId,
  name,
  data,
}: {
  user: User;
  phaseId: string;
  name?: string;
  data?: PhaseDataUpdate;
}): Promise<{ phase: ProcessPhase; profile: Profile }> => {
  if (name === undefined && data === undefined) {
    throw new ValidationError('Nothing to update');
  }

  const { profileId, processInstanceId } = await getPhaseAsDecisionAdmin({
    user,
    phaseId,
  });

  const { formSchemas: formSchemaUpdates, ...phaseData } = data ?? {};
  const formSchema =
    formSchemaUpdates === undefined
      ? undefined
      : assertSingleValidFormSchema(formSchemaUpdates);
  const patch = data === undefined ? undefined : toPhaseDataPatch(phaseData);
  // Only when touched: converted legacy phases can hold settings with no schema.
  const touchesSettings =
    patch !== undefined &&
    (patch.set.settings !== undefined ||
      patch.set.settingsSchema !== undefined);
  // Only when touched: a stored pair that is already reversed must not block
  // unrelated edits.
  const touchesDates =
    patch !== undefined &&
    (patch.set.startDate !== undefined || patch.set.endDate !== undefined);

  const { result } = await writePhasesWithLock({
    processInstanceId,
    write: async (tx, stored) => {
      const [profile] =
        name === undefined
          ? await tx.select().from(profiles).where(eq(profiles.id, profileId))
          : await tx
              .update(profiles)
              .set({ name })
              .where(eq(profiles.id, profileId))
              .returning();

      const formSchemaId =
        formSchema &&
        (await writePhaseFormSchema({
          tx,
          phaseId,
          processInstanceId,
          stored,
          formSchema,
        }));

      const [phase] =
        patch === undefined
          ? await tx
              .select()
              .from(processPhases)
              .where(eq(processPhases.id, phaseId))
          : await tx
              .update(processPhases)
              .set({
                data: patch.clear.reduce(
                  (merged, key) => sql`${merged} - ${key}::text`,
                  sql`(${processPhases.data} || ${JSON.stringify({
                    ...patch.set,
                    ...(formSchemaId && { formSchemaId }),
                  })}::jsonb)`,
                ),
              })
              .where(eq(processPhases.id, phaseId))
              .returning();

      if (!profile || !phase) {
        throw new NotFoundError('Phase', phaseId);
      }

      // Checked on the merged row so a failure rolls the write back.
      if (touchesSettings) {
        assertPhaseSettings({
          data: readPhaseSettings(phase.data),
          phaseLabel: profile.name,
        });
      }
      if (touchesDates) {
        assertPhaseEndsAfterStart(phase.data);
      }

      return { phase, profile };
    },
  });

  return result;
};

const assertPhaseEndsAfterStart = (data: unknown): void => {
  if (
    typeof data !== 'object' ||
    data === null ||
    !('startDate' in data) ||
    !('endDate' in data) ||
    typeof data.startDate !== 'string' ||
    typeof data.endDate !== 'string'
  ) {
    return;
  }
  if (Date.parse(data.endDate) < Date.parse(data.startDate)) {
    throw new ValidationError('A phase cannot end before it starts', {
      endDate: 'End the phase on or after its start date',
    });
  }
};

const toPhaseDataPatch = (
  input: Omit<PhaseDataUpdate, 'formSchemas'>,
): { set: PhaseData; clear: ClearablePhaseField[] } => {
  const { headline, rubricTemplate, proposalTemplate, ...rest } = input;

  const clear: ClearablePhaseField[] = [];
  if (headline === null) {
    clear.push('headline');
  }
  if (rubricTemplate === null) {
    clear.push('rubricTemplate');
  }
  if (proposalTemplate === null) {
    clear.push('proposalTemplate');
  }

  const set: PhaseData = {
    ...rest,
    ...(headline != null && { headline }),
    ...(rubricTemplate != null && { rubricTemplate }),
    ...(proposalTemplate != null && { proposalTemplate }),
  };
  assertPhaseSchemasCompile(set);

  return { set, clear };
};

const assertSingleValidFormSchema = (
  formSchemaUpdates: PhaseFormSchemaInput[],
): PhaseFormSchemaInput => {
  const [formSchema, ...others] = formSchemaUpdates;
  if (!formSchema || others.length > 0) {
    throw new ValidationError('A phase supports only one form for now', {
      formSchemas: 'Send exactly one form',
    });
  }

  assertPhaseSchemasCompile({ proposalTemplate: formSchema.schema });

  const { properties, required } = formSchema.schema;
  if (
    !properties?.[PROPOSAL_TITLE_FIELD] ||
    !required?.includes(PROPOSAL_TITLE_FIELD)
  ) {
    throw new ValidationError('The form needs a required title field', {
      formSchemas: 'Keep the title field and make it required',
    });
  }

  return formSchema;
};

const writePhaseFormSchema = async ({
  tx,
  phaseId,
  processInstanceId,
  stored,
  formSchema,
}: {
  tx: TransactionType;
  phaseId: string;
  processInstanceId: string;
  stored: { phases: ProcessPhaseWithProfile[]; status: string | null };
  formSchema: PhaseFormSchemaInput;
}): Promise<string> => {
  const currentFormSchemaId = stored.phases.find(({ id }) => id === phaseId)
    ?.data.formSchemaId;

  if (formSchema.id === undefined) {
    // Until the backfill: older proposals have no form row.
    if (stored.status !== ProcessStatus.DRAFT) {
      throw new ConflictError(
        'A form can be added only while the decision is a draft',
      );
    }
    if (currentFormSchemaId !== undefined) {
      throw new ConflictError(
        'This phase already has a form. Send its id to change it.',
      );
    }

    const [created] = await tx
      .insert(formSchemas)
      .values({
        processInstanceId,
        name: formSchema.name ?? PHASE_FORM_SCHEMA_NAME,
        schema: formSchema.schema,
      })
      .returning({ id: formSchemas.id });
    if (!created) {
      throw new CommonError('Failed to create the phase form');
    }
    return created.id;
  }

  if (formSchema.id !== currentFormSchemaId) {
    throw new ValidationError('The form does not belong to this phase', {
      formSchemas: "Send the id of this phase's form",
    });
  }

  const [updated] = await tx
    .update(formSchemas)
    .set({
      schema: formSchema.schema,
      ...(formSchema.name !== undefined && { name: formSchema.name }),
    })
    .where(
      and(
        eq(formSchemas.id, formSchema.id),
        eq(formSchemas.processInstanceId, processInstanceId),
      ),
    )
    .returning({ id: formSchemas.id });
  if (!updated) {
    throw new NotFoundError('Form schema', formSchema.id);
  }
  return updated.id;
};
