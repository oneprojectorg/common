import type { TransactionType } from '@op/db/client';
import { formSchemas, processPhaseFormSchemas } from '@op/db/schema';

import { CommonError, ValidationError } from '../../utils';
import { isProposalTemplate } from './readProposalTemplate';
import type {
  PhaseFormSchemaLink,
  PhaseInstanceData,
} from './schemas/instanceData';
import type { ProposalTemplateSchema, RubricTemplateSchema } from './types';
import { getPhaseFormSchemaId } from './utils/getPhaseFormSchemaId';
import { collectsProposals, isReviewPhase } from './utils/phaseSettings';
import { PROPOSAL_TITLE_FIELD } from './utils/proposalFormValidity';

const PHASE_FORM_SCHEMA_NAME = 'Proposal';
export const RUBRIC_FORM_SCHEMA_NAME = 'Rubric';

export type CopiedForm = { name: string; schema: ProposalTemplateSchema };

// Labels are stored as written, in English like the presets.
export const DEFAULT_PROPOSAL_FORM: ProposalTemplateSchema = {
  type: 'object',
  properties: {
    [PROPOSAL_TITLE_FIELD]: {
      type: 'string',
      title: 'Title',
      'x-format': 'short-text',
    },
    summary: {
      type: 'string',
      title: 'Summary',
      'x-format': 'long-text',
    },
  },
  'x-field-order': [PROPOSAL_TITLE_FIELD, 'summary'],
  required: [PROPOSAL_TITLE_FIELD],
};

export const insertFormSchema = async ({
  tx,
  processInstanceId,
  name = PHASE_FORM_SCHEMA_NAME,
  schema,
}: {
  tx: TransactionType;
  processInstanceId: string;
  name?: string;
  schema: ProposalTemplateSchema;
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
  template,
}: {
  tx: TransactionType;
  processInstanceId: string;
  phase: Pick<PhaseInstanceData, 'rules' | 'formSchemas'>;
  template: ProposalTemplateSchema | null;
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
    schema: template ?? DEFAULT_PROPOSAL_FORM,
  });
};

/**
 * Gives each listed phase that collects proposals a form row, and moves the
 * own rubric of each phase into a rubric form row. A phase with a
 * form in `formByPhaseId` gets that form whatever its rules, so a copy that
 * drops the phase's rules keeps its questions.
 */
export const attachPhaseForms = async ({
  tx,
  processInstanceId,
  phases,
  phaseIds,
  formByPhaseId,
  instanceTemplate,
}: {
  tx: TransactionType;
  processInstanceId: string;
  phases: readonly PhaseInstanceData[];
  // Omitted, every phase is considered.
  phaseIds?: ReadonlySet<string>;
  // A form a phase starts with in place of the instance's.
  formByPhaseId?: ReadonlyMap<string, CopiedForm>;
  instanceTemplate: ProposalTemplateSchema | null;
}): Promise<PhaseInstanceData[]> => {
  const withForms: PhaseInstanceData[] = [];
  for (const phase of phases) {
    const listed = phaseIds?.has(phase.phaseId) ?? true;
    const proposalFormSchemaId =
      listed && getPhaseFormSchemaId({ phase, type: 'proposal' }) === null
        ? await insertProposalForm({
            tx,
            processInstanceId,
            phase,
            form: formByPhaseId?.get(phase.phaseId),
            instanceTemplate,
          })
        : undefined;
    const reviewFormSchemaId = await insertPhaseRubricForm({
      tx,
      processInstanceId,
      phase,
      rubric: phase.rubricTemplate,
    });

    const added = toPhaseFormSchemaLinks({
      proposal: proposalFormSchemaId,
      review: reviewFormSchemaId,
    });
    const rowPhase = reviewFormSchemaId ? withoutPhaseRubric(phase) : phase;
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

/**
 * Gives each phase a rubric form row and `review` link of its own: its own
 * rubric, else `instanceRubric` when it is a review phase. Leaves proposal
 * forms alone.
 */
export const attachPhaseRubricForms = async ({
  tx,
  processInstanceId,
  phases,
  instanceRubric,
}: {
  tx: TransactionType;
  processInstanceId: string;
  phases: readonly PhaseInstanceData[];
  instanceRubric?: RubricTemplateSchema;
}): Promise<PhaseInstanceData[]> => {
  const withRubrics: PhaseInstanceData[] = [];
  for (const phase of phases) {
    const reviewFormSchemaId = await insertPhaseRubricForm({
      tx,
      processInstanceId,
      phase,
      rubric:
        phase.rubricTemplate ??
        (isReviewPhase(phase) ? instanceRubric : undefined),
    });
    withRubrics.push(
      reviewFormSchemaId
        ? {
            ...withoutPhaseRubric(phase),
            formSchemas: [
              ...(phase.formSchemas ?? []),
              ...toPhaseFormSchemaLinks({ review: reviewFormSchemaId }),
            ],
          }
        : phase,
    );
  }
  return withRubrics;
};

/** Refuses a rubric that the phase loader cannot read back from its form row. */
export const assertRubricReadable = (
  rubric: RubricTemplateSchema,
): RubricTemplateSchema & ProposalTemplateSchema => {
  if (!isProposalTemplate(rubric)) {
    throw new ValidationError('The rubric is not a valid form', {
      rubricTemplate:
        'Give properties as an object and x-field-order as a list of field names',
    });
  }
  return rubric;
};

/** The phase without its own rubric, which a form row holds in its place. */
export const withoutPhaseRubric = ({
  rubricTemplate: _rubricTemplate,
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
  rubric?: RubricTemplateSchema;
}): Promise<string | undefined> =>
  rubric && getPhaseFormSchemaId({ phase, type: 'review' }) === null
    ? insertFormSchema({
        tx,
        processInstanceId,
        name: RUBRIC_FORM_SCHEMA_NAME,
        schema: assertRubricReadable(rubric),
      })
    : undefined;

const insertProposalForm = async ({
  tx,
  processInstanceId,
  phase,
  form,
  instanceTemplate,
}: {
  tx: TransactionType;
  processInstanceId: string;
  phase: PhaseInstanceData;
  form?: CopiedForm;
  instanceTemplate: ProposalTemplateSchema | null;
}): Promise<string | undefined> =>
  form
    ? insertFormSchema({
        tx,
        processInstanceId,
        name: form.name,
        schema: form.schema,
      })
    : insertCollectingPhaseForm({
        tx,
        processInstanceId,
        phase,
        template: instanceTemplate,
      });
