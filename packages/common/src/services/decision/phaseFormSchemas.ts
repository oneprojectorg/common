import type { TransactionType } from '@op/db/client';
import { formSchemas, processPhaseFormSchemas } from '@op/db/schema';

import { CommonError } from '../../utils';
import type {
  PhaseFormSchemaLink,
  PhaseInstanceData,
} from './schemas/instanceData';
import type { ProposalTemplateSchema } from './types';
import { getPhaseFormSchemaId } from './utils/getPhaseFormSchemaId';
import { collectsProposals } from './utils/phaseSettings';
import { PROPOSAL_TITLE_FIELD } from './utils/proposalFormValidity';

const PHASE_FORM_SCHEMA_NAME = 'Proposal';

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
 * Creates the form row of a new phase that collects proposals, from the form
 * the phase resolves to: its own template, else `template`, else the default.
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
  phase: Pick<PhaseInstanceData, 'rules' | 'proposalTemplate' | 'formSchemas'>;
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
    schema: phase.proposalTemplate ?? template ?? DEFAULT_PROPOSAL_FORM,
  });
};

/**
 * Gives each listed phase that collects proposals a form row. A phase with a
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
    if (!listed || getPhaseFormSchemaId({ phase, type: 'proposal' }) !== null) {
      withForms.push(phase);
      continue;
    }

    const form = formByPhaseId?.get(phase.phaseId);
    const formSchemaId = form
      ? await insertFormSchema({
          tx,
          processInstanceId,
          name: form.name,
          schema: form.schema,
        })
      : await insertCollectingPhaseForm({
          tx,
          processInstanceId,
          phase,
          template: instanceTemplate,
        });
    withForms.push(
      formSchemaId
        ? { ...phase, formSchemas: [{ id: formSchemaId, type: 'proposal' }] }
        : phase,
    );
  }
  return withForms;
};
