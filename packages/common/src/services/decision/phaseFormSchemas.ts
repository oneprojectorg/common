import type { TransactionType } from '@op/db/client';
import { formSchemas, processPhaseFormSchemas } from '@op/db/schema';

import { CommonError, ValidationError } from '../../utils';
import { isFormJsonSchema } from './readFormJsonSchema';
import type {
  PhaseFormSchemaLink,
  PhaseInstanceData,
} from './schemas/instanceData';
import type { FormJsonSchema } from './types';
import { getPhaseFormSchemaId } from './utils/getPhaseFormSchemaId';
import { collectsProposals, isReviewPhase } from './utils/phaseSettings';
import { PROPOSAL_TITLE_FIELD } from './utils/proposalFormValidity';

const DEFAULT_FORM_SCHEMA_NAMES: Record<PhaseFormSchemaLink['type'], string> = {
  proposal: 'Proposal',
  review: 'Rubric',
};

export type CopiedForm = { name: string; schema: FormJsonSchema };

const DEFAULT_PROPOSAL_TITLE_LABEL = 'Proposal name';

/**
 * A new phase's form: only the required title. Labels are stored as written,
 * so a caller that knows the creator's language passes the title's name.
 */
export const createDefaultProposalForm = (
  titleLabel = DEFAULT_PROPOSAL_TITLE_LABEL,
): FormJsonSchema => ({
  type: 'object',
  properties: {
    [PROPOSAL_TITLE_FIELD]: {
      type: 'string',
      title: titleLabel,
      'x-format': 'short-text',
    },
  },
  'x-field-order': [PROPOSAL_TITLE_FIELD],
  required: [PROPOSAL_TITLE_FIELD],
});

export const insertFormSchema = async ({
  tx,
  processInstanceId,
  type,
  name = DEFAULT_FORM_SCHEMA_NAMES[type],
  schema,
}: {
  tx: TransactionType;
  processInstanceId: string;
  type: PhaseFormSchemaLink['type'];
  // Omitted, the form gets the default name of its type.
  name?: string;
  schema: FormJsonSchema;
}): Promise<string> => {
  const [created] = await tx
    .insert(formSchemas)
    .values({ processInstanceId, name, schema })
    .returning({ id: formSchemas.id });
  if (!created) {
    throw new CommonError('Failed to create the phase form');
  }
  return created.id;
};

export const insertPhaseFormSchemaLink = async ({
  tx,
  processPhaseId,
  formSchemaId,
  type,
}: {
  tx: TransactionType;
  processPhaseId: string;
  formSchemaId: string;
  type: PhaseFormSchemaLink['type'];
}): Promise<void> => {
  await tx
    .insert(processPhaseFormSchemas)
    .values({ processPhaseId, formSchemaId, type });
};

/**
 * Creates the form row of a new phase that collects proposals, from
 * `template`, else the default.
 * Returns undefined when the phase gets no row.
 */
export const insertCollectingPhaseForm = async ({
  tx,
  processInstanceId,
  phase,
  formSchema,
  titleLabel,
}: {
  tx: TransactionType;
  processInstanceId: string;
  phase: Pick<PhaseInstanceData, 'rules' | 'formSchemas'>;
  formSchema: FormJsonSchema | null;
  titleLabel?: string;
}): Promise<string | undefined> => {
  if (
    getPhaseFormSchemaId({ phase, type: 'proposal' }) !== null ||
    !collectsProposals(phase)
  ) {
    return undefined;
  }

  return insertFormSchema({
    tx,
    processInstanceId,
    type: 'proposal',
    schema: formSchema ?? createDefaultProposalForm(titleLabel),
  });
};

export type ProposalFormOptions = {
  // Omitted, every phase is considered.
  phaseIds?: ReadonlySet<string>;
  // A form a phase starts with in place of the instance's.
  formByPhaseId?: ReadonlyMap<string, CopiedForm>;
  // The default form's title name, in the creator's language.
  titleLabel?: string;
};

/**
 * Gives each phase a rubric form row and `review` link of its own: its own
 * rubric, else `instanceRubric` when it is a review phase. With
 * `proposalForms`, also gives each listed phase that collects proposals a form
 * row; a phase with a form in `formByPhaseId` gets that form whatever its
 * rules, so a copy that drops the phase's rules keeps its questions.
 */
export const attachPhaseForms = async ({
  tx,
  processInstanceId,
  phases,
  proposalForms,
  instanceRubric,
}: {
  tx: TransactionType;
  processInstanceId: string;
  phases: readonly PhaseInstanceData[];
  // Omitted, no phase gets a proposal form row.
  proposalForms?: ProposalFormOptions & {
    instanceFormSchema: FormJsonSchema | null;
  };
  instanceRubric?: FormJsonSchema;
}): Promise<PhaseInstanceData[]> => {
  const withForms: PhaseInstanceData[] = [];
  for (const phase of phases) {
    const listed =
      proposalForms !== undefined &&
      (proposalForms.phaseIds?.has(phase.phaseId) ?? true);
    const proposalFormSchemaId =
      listed && getPhaseFormSchemaId({ phase, type: 'proposal' }) === null
        ? await insertProposalForm({
            tx,
            processInstanceId,
            phase,
            form: proposalForms.formByPhaseId?.get(phase.phaseId),
            instanceFormSchema: proposalForms.instanceFormSchema,
            titleLabel: proposalForms.titleLabel,
          })
        : undefined;
    const reviewFormSchemaId = await insertPhaseRubricForm({
      tx,
      processInstanceId,
      phase,
      rubric:
        phase.reviewFormSchema ??
        (isReviewPhase(phase) ? instanceRubric : undefined),
    });

    const added = toPhaseFormSchemaLinks({
      proposal: proposalFormSchemaId,
      review: reviewFormSchemaId,
    });
    const rowPhase = reviewFormSchemaId
      ? withoutReviewFormSchema(phase)
      : phase;
    withForms.push(
      added.length > 0
        ? {
            ...rowPhase,
            formSchemas: [...(phase.formSchemas ?? []), ...added],
          }
        : rowPhase,
    );
  }
  return withForms;
};

/** Refuses a rubric that the phase loader cannot read back from its form row. */
export const assertRubricReadable = (
  rubric: FormJsonSchema,
): FormJsonSchema => {
  if (!isFormJsonSchema(rubric)) {
    throw new ValidationError('The rubric is not a valid form', {
      formSchemas:
        'Give properties as an object and x-field-order as a list of field names',
    });
  }
  return rubric;
};

/** The phase without its review form, which a form row holds in its place. */
export const withoutReviewFormSchema = ({
  reviewFormSchema: _reviewFormSchema,
  ...phase
}: PhaseInstanceData): PhaseInstanceData => phase;

/** The links of the form rows a phase was just given, by type. */
export const toPhaseFormSchemaLinks = ({
  proposal,
  review,
}: {
  proposal?: string;
  review?: string;
}): PhaseFormSchemaLink[] => [
  ...(proposal ? [{ id: proposal, type: 'proposal' as const }] : []),
  ...(review ? [{ id: review, type: 'review' as const }] : []),
];

const insertPhaseRubricForm = async ({
  tx,
  processInstanceId,
  phase,
  rubric,
}: {
  tx: TransactionType;
  processInstanceId: string;
  phase: PhaseInstanceData;
  rubric?: FormJsonSchema;
}): Promise<string | undefined> =>
  rubric && getPhaseFormSchemaId({ phase, type: 'review' }) === null
    ? insertFormSchema({
        tx,
        processInstanceId,
        type: 'review',
        schema: assertRubricReadable(rubric),
      })
    : undefined;

const insertProposalForm = async ({
  tx,
  processInstanceId,
  phase,
  form,
  instanceFormSchema,
  titleLabel,
}: {
  tx: TransactionType;
  processInstanceId: string;
  phase: PhaseInstanceData;
  form?: CopiedForm;
  instanceFormSchema: FormJsonSchema | null;
  titleLabel?: string;
}): Promise<string | undefined> =>
  form
    ? insertFormSchema({
        tx,
        processInstanceId,
        type: 'proposal',
        name: form.name,
        schema: form.schema,
      })
    : insertCollectingPhaseForm({
        tx,
        processInstanceId,
        phase,
        formSchema: instanceFormSchema,
        titleLabel,
      });
