import { db } from '@op/db/client';
import type { ProcessInstance, Proposal } from '@op/db/schema';

import { NotFoundError, ValidationError } from '../../utils';
import type { PhaseInstanceData } from './schemas/instanceData';
import type { ProposalTemplateSchema } from './types';
import {
  getPhaseProposalTemplate,
  resolvePhaseTemplate,
} from './utils/phaseTemplates';

export type ProposalTemplateInstance = Pick<
  ProcessInstance,
  'instanceData' | 'processId'
>;

/**
 * Resolves a proposal's template: the `formSchemaId` row when set, otherwise
 * `instanceData.proposalTemplate`, then the process schema.
 * A missing form schema row throws; there is no fallback to another template.
 * Pass the proposal's own `formSchemaId`, or `null` only to read the instance
 * template on purpose.
 */
export async function resolveProposalTemplate(
  instanceData: unknown,
  processId: string | null,
  formSchemaId: string | null,
): Promise<ProposalTemplateSchema | null> {
  if (formSchemaId) {
    return getFormSchemaTemplate(formSchemaId);
  }

  return resolveInstanceTemplate({ instanceData, processId });
}

/**
 * The template a proposal written in `phaseId` is read under: the phase's
 * `formSchemaId` row, else the phase's own template, else the instance's.
 * `formSchemaId` is null when no row is the source.
 */
export async function resolvePhaseProposalTemplate({
  instance,
  phaseId,
}: {
  instance: ProposalTemplateInstance & {
    phases: readonly PhaseInstanceData[];
  };
  phaseId: string;
}): Promise<{
  formSchemaId: string | null;
  formSchemaName: string | null;
  template: ProposalTemplateSchema;
} | null> {
  const formSchemaId = resolvePhaseTemplate(
    instance,
    phaseId,
    (phase) => phase.formSchemaId,
    undefined,
  );

  if (formSchemaId) {
    const { name, template } = await getFormSchemaRow(formSchemaId);
    return { formSchemaId, formSchemaName: name, template };
  }

  const template =
    getPhaseProposalTemplate({ phases: instance.phases }, phaseId) ??
    (await resolveInstanceTemplate(instance));

  return template
    ? { formSchemaId: null, formSchemaName: null, template }
    : null;
}

/** List form of `resolveProposalTemplate`. Returns a lookup by proposal id. */
export async function resolveProposalTemplates({
  proposals,
  instance,
}: {
  proposals: ReadonlyArray<Pick<Proposal, 'id' | 'formSchemaId'>>;
  instance: ProposalTemplateInstance;
}): Promise<(proposalId: string) => ProposalTemplateSchema | null> {
  const formSchemaIds = [
    ...new Set(
      proposals
        .map((proposal) => proposal.formSchemaId)
        .filter((id): id is string => id !== null),
    ),
  ];
  const needsInstanceTemplate = proposals.some(
    (proposal) => proposal.formSchemaId === null,
  );

  const [formTemplates, instanceTemplate] = await Promise.all([
    getFormSchemaTemplates(formSchemaIds),
    needsInstanceTemplate ? resolveInstanceTemplate(instance) : null,
  ]);

  const templates = new Map<string, ProposalTemplateSchema | null>();
  for (const proposal of proposals) {
    templates.set(
      proposal.id,
      proposal.formSchemaId === null
        ? instanceTemplate
        : getRequired(formTemplates, proposal.formSchemaId),
    );
  }

  return (proposalId) => {
    const template = templates.get(proposalId);
    if (template === undefined) {
      throw new NotFoundError('Proposal', proposalId);
    }

    return template;
  };
}

export async function getFormSchemaTemplates(
  formSchemaIds: readonly string[],
): Promise<ReadonlyMap<string, ProposalTemplateSchema>> {
  const rows =
    formSchemaIds.length > 0
      ? await db.query.formSchemas.findMany({
          where: { id: { in: [...formSchemaIds] } },
          columns: { id: true, schema: true },
        })
      : [];
  const templates = new Map(
    rows.map((row) => [row.id, asProposalTemplate(row.schema)]),
  );

  const missing = formSchemaIds.find((id) => !templates.has(id));
  if (missing) {
    throw new NotFoundError('Form schema', missing);
  }

  return templates;
}

const getRequired = (
  templates: ReadonlyMap<string, ProposalTemplateSchema>,
  formSchemaId: string,
): ProposalTemplateSchema => {
  const template = templates.get(formSchemaId);
  if (!template) {
    throw new NotFoundError('Form schema', formSchemaId);
  }

  return template;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const isProposalTemplate = (value: unknown): value is ProposalTemplateSchema =>
  isRecord(value) &&
  (value.properties === undefined || isRecord(value.properties)) &&
  (value['x-field-order'] === undefined ||
    (Array.isArray(value['x-field-order']) &&
      value['x-field-order'].every((field) => typeof field === 'string')));

/**
 * The proposal template held under `proposalTemplate` in an instance's data
 * or a process's schema, if any.
 */
export const readProposalTemplate = (
  data: unknown,
): ProposalTemplateSchema | null =>
  isRecord(data) && isProposalTemplate(data.proposalTemplate)
    ? data.proposalTemplate
    : null;

async function getFormSchemaTemplate(
  formSchemaId: string,
): Promise<ProposalTemplateSchema> {
  return (await getFormSchemaRow(formSchemaId)).template;
}

async function getFormSchemaRow(
  formSchemaId: string,
): Promise<{ name: string; template: ProposalTemplateSchema }> {
  const row = await db.query.formSchemas.findFirst({
    where: { id: formSchemaId },
    columns: { name: true, schema: true },
  });

  if (!row) {
    throw new NotFoundError('Form schema', formSchemaId);
  }

  return { name: row.name, template: asProposalTemplate(row.schema) };
}

const asProposalTemplate = (schema: unknown): ProposalTemplateSchema => {
  if (!isProposalTemplate(schema)) {
    throw new ValidationError('Form schema is not a proposal template');
  }

  return schema;
};

/** The instance's own proposal template, else its process's. */
export async function resolveInstanceTemplate({
  instanceData,
  processId,
}: {
  instanceData: unknown;
  processId: string | null;
}): Promise<ProposalTemplateSchema | null> {
  const fromInstance = readProposalTemplate(instanceData);

  if (fromInstance) {
    return fromInstance;
  }

  if (!processId) {
    return null;
  }

  const process = await db.query.decisionProcesses.findFirst({
    where: { id: processId },
    columns: { processSchema: true },
  });

  return readProposalTemplate(process?.processSchema);
}
