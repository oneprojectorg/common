import type { TransactionType } from '@op/db/client';
import { formSchemas } from '@op/db/schema';

import { CommonError } from '../../utils';
import type { PhaseInstanceData } from './schemas/instanceData';
import type { ProposalTemplateSchema } from './types';
import { PROPOSAL_TITLE_FIELD } from './utils/phaseReadiness';
import { isDevelopPhase, isSubmitPhase } from './utils/phaseSettings';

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

/**
 * Creates the form row of a new phase that collects proposals, from the form
 * the phase resolves to: its own template, else `template`, else the default.
 * Returns undefined when the phase gets no row.
 */
export const insertPhaseFormSchema = async ({
  tx,
  processInstanceId,
  phase,
  template,
  name,
}: {
  tx: TransactionType;
  processInstanceId: string;
  phase: Pick<PhaseInstanceData, 'rules' | 'proposalTemplate' | 'formSchemaId'>;
  template: ProposalTemplateSchema | null;
  name?: string;
}): Promise<string | undefined> => {
  if (
    phase.formSchemaId !== undefined ||
    !(isSubmitPhase(phase) || isDevelopPhase(phase))
  ) {
    return undefined;
  }

  return insertFormSchema({
    tx,
    processInstanceId,
    name,
    schema: phase.proposalTemplate ?? template ?? DEFAULT_PROPOSAL_FORM,
  });
};

/**
 * Gives each listed phase that collects proposals a form row. A phase with a
 * form in `formByPhaseId` gets that form whatever its rules, so a copy that
 * drops the phase's rules keeps its questions.
 */
export const insertPhaseFormSchemas = async ({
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
    withForms.push(
      await withPhaseFormSchema({
        tx,
        processInstanceId,
        phase,
        listed: phaseIds?.has(phase.phaseId) ?? true,
        form: formByPhaseId?.get(phase.phaseId),
        instanceTemplate,
      }),
    );
  }
  return withForms;
};

const withPhaseFormSchema = async ({
  tx,
  processInstanceId,
  phase,
  listed,
  form,
  instanceTemplate,
}: {
  tx: TransactionType;
  processInstanceId: string;
  phase: PhaseInstanceData;
  listed: boolean;
  form: CopiedForm | undefined;
  instanceTemplate: ProposalTemplateSchema | null;
}): Promise<PhaseInstanceData> => {
  if (!listed || phase.formSchemaId !== undefined) {
    return phase;
  }

  const formSchemaId = form
    ? await insertFormSchema({
        tx,
        processInstanceId,
        name: form.name,
        schema: form.schema,
      })
    : await insertPhaseFormSchema({
        tx,
        processInstanceId,
        phase,
        template: instanceTemplate,
      });

  return formSchemaId ? { ...phase, formSchemaId } : phase;
};
