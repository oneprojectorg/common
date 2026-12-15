import { trackPhaseSaved } from '@op/analytics';
import { GLOBAL_USER_PUBLIC } from '@op/core';
import { type TransactionType, and, db, eq, sql } from '@op/db/client';
import {
  type ProcessPhase,
  ProcessPhaseFormSchemaType,
  ProcessStatus,
  type Profile,
  formSchemas,
  processPhaseFormSchemas,
  processPhases,
  profiles,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { waitUntil } from '@vercel/functions';
import { isDeepStrictEqual } from 'node:util';

import type { SchemaRef } from '../../schemaMapping/schema';
import { ConflictError, NotFoundError, ValidationError } from '../../utils';
import { assertPhaseVoterCostField } from './assertVoterCostField';
import { emitDecisionMemberRolesChanged } from './events/emitDecisionMemberRolesChanged';
import {
  RUBRIC_FORM_SCHEMA_NAME,
  insertFormSchema,
  insertPhaseFormSchemaLink,
} from './phaseFormSchemas';
import {
  type PhaseData,
  type ProcessPhaseWithProfile,
  assertPhaseSchemasCompile,
  assertPhaseSettings,
  getPhaseAsDecisionAdmin,
  phaseIdOf,
  readPhaseSettings,
  toInstanceDataPhase,
  toPhaseRowData,
} from './phaseHelpers';
import { writePhasesWithLock } from './phaseWrites';
import { parseSchemaOptions } from './proposalDataSchema';
import { ensureProposalTaxonomyTerms } from './proposalTaxonomy';
import { readProposalTemplate } from './readProposalTemplate';
import type { PhaseOverride } from './schemas/instanceData';
import type { PhaseFormSchemaInput } from './schemas/phaseFormSchemas';
import type { PhaseRulesPatch } from './schemas/types';
import {
  getRankedChoicePipelineChange,
  rankedChoicePipeline,
} from './selectionPipeline/pipelines/rankedChoicePipeline';
import type { RubricTemplateSchema } from './types';
import { getPhaseFormSchemaId } from './utils/getPhaseFormSchemaId';
import { isInviteOnlyPhase } from './utils/phaseInviteePermissions';
import { applyPhaseRulesPatch } from './utils/phaseRulesPatch';
import {
  getVoterBudget,
  getVoterCostField,
  isReviewPhase,
  resolvePhaseKind,
} from './utils/phaseSettings';
import { PROPOSAL_TITLE_FIELD } from './utils/proposalFormValidity';

type ClearablePhaseField = 'headline' | 'rubricTemplate';

type ProposalFormInput = Extract<PhaseFormSchemaInput, { type: 'proposal' }>;
type ReviewFormInput = Extract<PhaseFormSchemaInput, { type: 'review' }>;

// `null` on a clearable field deletes the stored key.
export type PhaseDataUpdate = Omit<PhaseOverride, 'phaseId' | 'name'> &
  Pick<PhaseData, 'settingsSchema' | 'selectionPipeline' | 'inviteOnly'> & {
    formSchemas?: PhaseFormSchemaInput[];
    rulesPatch?: PhaseRulesPatch;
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

  const { profileId, processInstanceId, decisionProfileId } =
    await getPhaseAsDecisionAdmin({ user, phaseId });

  const {
    formSchemas: formSchemaUpdates,
    rulesPatch,
    ...phaseData
  } = data ?? {};
  if (rulesPatch && phaseData.rules) {
    throw new ValidationError('Send rules or rulesPatch, not both', {
      rulesPatch: 'Send the rule changes in rulesPatch alone',
    });
  }
  const { proposal: formSchema, review: reviewForm } =
    formSchemaUpdates === undefined
      ? {}
      : assertFormSchemasValid(formSchemaUpdates);
  const rubric = resolveRubricUpdate({
    rubricTemplate: phaseData.rubricTemplate,
    reviewForm,
  });
  const patch =
    data === undefined
      ? undefined
      : toPhaseDataPatch({
          ...phaseData,
          // The rubric lives in its form row; a save drops a blob rubric.
          rubricTemplate: rubric === undefined ? undefined : null,
        });

  // A proposal links to its categories through taxonomy terms matched by
  // label, so they exist before any participant can see the form.
  await ensureProposalTaxonomyTerms(
    parseSchemaOptions(formSchema?.schema.properties?.category).map((option) =>
      String(option.value),
    ),
  );

  // Only when touched: converted legacy phases can hold settings with no schema.
  const touchesSettings =
    patch !== undefined &&
    (patch.set.settings !== undefined ||
      patch.set.settingsSchema !== undefined);

  const { result, phases } = await writePhasesWithLock({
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

      await writePhaseRubricFormSchema({
        tx,
        phaseId,
        processInstanceId,
        stored,
        rubric,
      });

      const before = stored.phases.find((row) => row.id === phaseId);
      // Merged on the row read under the instance lock, so a rule saved since the client loaded stays.
      const patchedRules =
        rulesPatch && applyPhaseRulesPatch(before?.data.rules, rulesPatch);
      const write =
        patch &&
        withRankedChoicePipeline({
          before: before?.data,
          set: {
            ...patch.set,
            ...(patchedRules && { rules: patchedRules }),
          },
          clear: patch.clear,
        });

      const [phase] =
        write === undefined
          ? await tx
              .select()
              .from(processPhases)
              .where(eq(processPhases.id, phaseId))
          : await tx
              .update(processPhases)
              .set({
                data: write.clear.reduce(
                  (merged, key) => sql`${merged} - ${key}::text`,
                  sql`(${processPhases.data} || ${JSON.stringify(write.set)}::jsonb)`,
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

      if (before && (formSchemaId || changesVoterBudget(before, phase))) {
        // The link of a form created above is not in the rows read under the lock.
        const formSchemas = formSchemaId
          ? [
              ...before.formSchemas.filter(({ type }) => type !== 'proposal'),
              { id: formSchemaId, type: 'proposal' as const },
            ]
          : before.formSchemas;
        const phases = stored.phases.map((row) =>
          row.id === phaseId
            ? {
                ...row,
                data: toPhaseRowData(phase.data),
                formSchemas,
                name: profile.name,
              }
            : row,
        );

        await assertPhaseVoterCostField({
          instanceData: {
            proposalTemplate:
              readProposalTemplate(stored.instanceData) ?? undefined,
            phases: phases.map(toInstanceDataPhase),
          },
          processId: stored.processId,
          phaseId: phaseIdOf(before),
          db: tx,
        });
      }
      const wasOpenReviewWhileCurrent =
        stored.status === ProcessStatus.PUBLISHED &&
        before !== undefined &&
        phaseIdOf(before) === stored.currentStateId
          ? isOpenReviewPhase(before.data)
          : undefined;

      return { phase, profile, wasOpenReviewWhileCurrent };
    },
  });

  const saved = phases.find((row) => row.id === phaseId);
  // The current phase began or stopped letting every member review: by its
  // invite-only flag or by its rules.
  if (
    saved &&
    result.wasOpenReviewWhileCurrent !== undefined &&
    isOpenReviewPhase(saved.data) !== result.wasOpenReviewWhileCurrent
  ) {
    await refreshMemberReviewAssignments(decisionProfileId);
  }

  if (saved) {
    sendPhaseSaveEvents({
      user,
      processInstanceId,
      saved,
      formSchemaTypes: getSavedFormSchemaTypes({ formSchema, rubric }),
    });
  }

  // The loaded row carries the rubric of the review link.
  return {
    phase: saved ? { ...result.phase, data: saved.data } : result.phase,
    profile: result.profile,
  };
};

const sendPhaseSaveEvents = ({
  user,
  processInstanceId,
  saved,
  formSchemaTypes,
}: {
  user: User;
  processInstanceId: string;
  saved: ProcessPhaseWithProfile;
  formSchemaTypes: SchemaRef['type'][];
}): void => {
  waitUntil(
    trackPhaseSaved(user.id, processInstanceId, {
      phase_id: phaseIdOf(saved),
      phase_kind: resolvePhaseKind(saved.data),
      has_dates:
        saved.data.startDate !== undefined && saved.data.endDate !== undefined,
      form_schema_types: formSchemaTypes,
    }),
  );
};

/** Every member of the decision may review in the phase while it is current. */
const isOpenReviewPhase = (phase: PhaseData): boolean =>
  !isInviteOnlyPhase(phase) && isReviewPhase(phase);

const refreshMemberReviewAssignments = async (
  decisionProfileId: string,
): Promise<void> => {
  const members = await db.query.profileUsers.findMany({
    where: {
      profileId: decisionProfileId,
      authUserId: { ne: GLOBAL_USER_PUBLIC },
    },
    columns: { authUserId: true },
  });

  for (const { authUserId } of members) {
    emitDecisionMemberRolesChanged({
      decisionProfileId,
      authUserId,
      addedRoleIds: [],
      removedRoleIds: [],
    });
  }
};

const changesVoterBudget = (
  before: ProcessPhaseWithProfile,
  after: ProcessPhase,
): boolean => {
  const was = toInstanceDataPhase(before);
  const is = toInstanceDataPhase({
    ...before,
    data: toPhaseRowData(after.data),
  });
  return (
    getVoterBudget(was) !== getVoterBudget(is) ||
    getVoterCostField(was) !== getVoterCostField(is)
  );
};

const withRankedChoicePipeline = ({
  before = {},
  set,
  clear,
}: {
  before?: PhaseData;
  set: Record<string, unknown>;
  clear: string[];
}): { set: Record<string, unknown>; clear: string[] } => {
  const change = getRankedChoicePipelineChange({
    before,
    after: toPhaseRowData({ ...before, ...set }),
  });

  if (change === 'attach') {
    return { set: { ...set, selectionPipeline: rankedChoicePipeline }, clear };
  }
  if (change === 'remove') {
    return { set, clear: [...clear, 'selectionPipeline'] };
  }

  return { set, clear };
};

const toPhaseDataPatch = (
  input: Omit<PhaseDataUpdate, 'formSchemas'>,
): { set: PhaseData; clear: ClearablePhaseField[] } => {
  const { headline, rubricTemplate, ...rest } = input;

  const clear: ClearablePhaseField[] = [];
  if (headline === null) {
    clear.push('headline');
  }
  if (rubricTemplate === null) {
    clear.push('rubricTemplate');
  }

  const set: PhaseData = {
    ...rest,
    ...(headline != null && { headline }),
    ...(rubricTemplate != null && { rubricTemplate }),
  };
  assertPhaseSchemasCompile(set);

  return { set, clear };
};

const assertFormSchemasValid = (
  formSchemaUpdates: PhaseFormSchemaInput[],
): { proposal?: ProposalFormInput; review?: ReviewFormInput } => {
  const [proposal, ...otherProposals] = formSchemaUpdates.filter(
    (entry): entry is ProposalFormInput => entry.type === 'proposal',
  );
  const [review, ...otherReviews] = formSchemaUpdates.filter(
    (entry): entry is ReviewFormInput => entry.type === 'review',
  );
  if (
    formSchemaUpdates.length === 0 ||
    otherProposals.length > 0 ||
    otherReviews.length > 0
  ) {
    throw new ValidationError(
      'A phase supports only one form of each type for now',
      { formSchemas: 'Send at most one form of each type' },
    );
  }

  if (proposal) {
    assertProposalFormValid(proposal);
  }

  return { proposal, review };
};

const assertProposalFormValid = (formSchema: ProposalFormInput): void => {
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
};

/**
 * The rubric this save writes: from the review form or from `rubricTemplate`.
 * `null` clears it, `undefined` leaves it as stored.
 */
const resolveRubricUpdate = ({
  rubricTemplate,
  reviewForm,
}: {
  rubricTemplate?: RubricTemplateSchema | null;
  reviewForm?: ReviewFormInput;
}): ReviewFormInput | null | undefined => {
  if (!reviewForm) {
    if (rubricTemplate == null) {
      return rubricTemplate;
    }
    assertPhaseSchemasCompile({ rubricTemplate });
    return { type: 'review', schema: rubricTemplate };
  }

  if (
    rubricTemplate !== undefined &&
    !isDeepStrictEqual(rubricTemplate, reviewForm.schema)
  ) {
    throw new ValidationError('The rubric and the review form differ', {
      formSchemas: 'Send the rubric once, or send the same rubric in both',
    });
  }

  assertPhaseSchemasCompile({ rubricTemplate: reviewForm.schema });
  return reviewForm;
};

const getSavedFormSchemaTypes = ({
  formSchema,
  rubric,
}: {
  formSchema?: ProposalFormInput;
  rubric: ReviewFormInput | null | undefined;
}): SchemaRef['type'][] => [
  ...(formSchema ? ['proposal' as const] : []),
  ...(rubric ? ['review' as const] : []),
];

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
  formSchema: ProposalFormInput;
}): Promise<string> => {
  const storedPhase = stored.phases.find(({ id }) => id === phaseId);
  const currentFormSchemaId = storedPhase
    ? getPhaseFormSchemaId({ phase: storedPhase, type: 'proposal' })
    : null;

  if (formSchema.id === undefined) {
    // Until the backfill: older proposals have no form row.
    if (stored.status !== ProcessStatus.DRAFT) {
      throw new ConflictError(
        'A form can be added only while the decision is a draft',
      );
    }
    if (currentFormSchemaId !== null) {
      throw new ConflictError(
        'This phase already has a form. Send its id to change it.',
      );
    }

    const formSchemaId = await insertFormSchema({
      tx,
      processInstanceId,
      name: formSchema.name,
      schema: formSchema.schema,
    });
    await insertPhaseFormSchemaLink({
      tx,
      processPhaseId: phaseId,
      formSchemaId,
      type: 'proposal',
    });
    return formSchemaId;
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

/** Writes the rubric to the phase's `review` link. A cleared rubric loses its link, and its form row stays. */
const writePhaseRubricFormSchema = async ({
  tx,
  phaseId,
  processInstanceId,
  stored,
  rubric,
}: {
  tx: TransactionType;
  phaseId: string;
  processInstanceId: string;
  stored: { phases: ProcessPhaseWithProfile[] };
  // Undefined when the save does not touch the rubric.
  rubric: ReviewFormInput | null | undefined;
}): Promise<void> => {
  if (rubric === undefined) {
    return;
  }
  const storedPhase = stored.phases.find(({ id }) => id === phaseId);
  if (!storedPhase) {
    throw new NotFoundError('Phase', phaseId);
  }
  const currentFormSchemaId = getPhaseFormSchemaId({
    phase: storedPhase,
    type: 'review',
  });

  if (rubric === null) {
    await tx
      .delete(processPhaseFormSchemas)
      .where(
        and(
          eq(processPhaseFormSchemas.processPhaseId, phaseId),
          eq(processPhaseFormSchemas.type, ProcessPhaseFormSchemaType.REVIEW),
        ),
      );
    return;
  }

  if (rubric.id !== undefined && rubric.id !== currentFormSchemaId) {
    throw new ValidationError('The rubric does not belong to this phase', {
      formSchemas: "Send the id of this phase's rubric, or no id",
    });
  }

  if (currentFormSchemaId === null) {
    const formSchemaId = await insertFormSchema({
      tx,
      processInstanceId,
      name: rubric.name ?? RUBRIC_FORM_SCHEMA_NAME,
      schema: rubric.schema,
    });
    await insertPhaseFormSchemaLink({
      tx,
      processPhaseId: phaseId,
      formSchemaId,
      type: 'review',
    });
    return;
  }

  await updateRubricFormSchema({
    tx,
    formSchemaId: currentFormSchemaId,
    processInstanceId,
    rubric,
  });
};

const updateRubricFormSchema = async ({
  tx,
  formSchemaId,
  processInstanceId,
  rubric,
}: {
  tx: TransactionType;
  formSchemaId: string;
  processInstanceId: string;
  rubric: ReviewFormInput;
}): Promise<void> => {
  const [updated] = await tx
    .update(formSchemas)
    .set({
      schema: rubric.schema,
      ...(rubric.name !== undefined && { name: rubric.name }),
    })
    .where(
      and(
        eq(formSchemas.id, formSchemaId),
        eq(formSchemas.processInstanceId, processInstanceId),
      ),
    )
    .returning({ id: formSchemas.id });
  if (!updated) {
    throw new NotFoundError('Form schema', formSchemaId);
  }
};
