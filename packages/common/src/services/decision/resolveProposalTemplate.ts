import { type DbClient, db } from '@op/db/client';
import type { ProcessInstance, Proposal } from '@op/db/schema';

import { NotFoundError, ValidationError } from '../../utils';
import {
  isProposalTemplate,
  readProposalTemplate,
} from './readProposalTemplate';
import type { PhaseInstanceData } from './schemas/instanceData';
import type { ProposalTemplateSchema } from './types';
import { getPhaseFormSchemaId } from './utils/getPhaseFormSchemaId';
import { getPhaseThenPreviousPhases } from './utils/phaseOrder';

export type ProposalTemplateInstance = Pick<
  ProcessInstance,
  'instanceData' | 'processId'
>;

type FormSchemaRow = { name: string; template: ProposalTemplateSchema };

type ResolvedPhaseProposalTemplate = {
  formSchemaId: string | null;
  formSchemaName: string | null;
  template: ProposalTemplateSchema;
};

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
 * proposal form row, else the phase's own template, else the instance's.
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
}): Promise<ResolvedPhaseProposalTemplate | null> {
  return resolveTemplateOfPhase({
    instance,
    phase: instance.phases.find((phase) => phase.phaseId === phaseId),
  });
}

/** The form of the phase, else of the nearest earlier phase that has one, else the instance's. */
export async function resolveEffectiveProposalTemplate({
  instance,
  phaseId,
}: {
  instance: ProposalTemplateInstance & {
    phases: readonly PhaseInstanceData[];
  };
  phaseId: string;
}): Promise<ResolvedPhaseProposalTemplate | null> {
  return resolveTemplateOfPhase({
    instance,
    phase: getPhaseThenPreviousPhases({ source: instance, phaseId }).find(
      (phase) => hasProposalFormLink(phase) || phase.proposalTemplate,
    ),
  });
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

async function resolveTemplateOfPhase({
  instance,
  phase,
}: {
  instance: ProposalTemplateInstance;
  phase?: PhaseInstanceData;
}): Promise<ResolvedPhaseProposalTemplate | null> {
  const formSchemaId = phase
    ? getPhaseFormSchemaId({ phase, type: 'proposal' })
    : null;

  if (formSchemaId) {
    const { name, template } = await getFormSchemaRow(formSchemaId);
    return { formSchemaId, formSchemaName: name, template };
  }

  const template =
    phase?.proposalTemplate ?? (await resolveInstanceTemplate(instance));

  return template
    ? { formSchemaId: null, formSchemaName: null, template }
    : null;
}

// A phase with two proposal links is still chosen, so `resolveTemplateOfPhase` throws for it.
const hasProposalFormLink = (phase: PhaseInstanceData): boolean =>
  (phase.formSchemas ?? []).some(({ type }) => type === 'proposal');

export async function getFormSchemaTemplates(
  formSchemaIds: readonly string[],
  client: DbClient = db,
): Promise<ReadonlyMap<string, ProposalTemplateSchema>> {
  const rows = await getFormSchemaRows(formSchemaIds, client);

  return new Map(
    [...rows].map(([id, { template }]) => [id, template] as const),
  );
}

export async function getFormSchemaRows(
  formSchemaIds: readonly string[],
  client: DbClient = db,
): Promise<ReadonlyMap<string, FormSchemaRow>> {
  const rows =
    formSchemaIds.length > 0
      ? await client.query.formSchemas.findMany({
          where: { id: { in: [...formSchemaIds] } },
          columns: { id: true, name: true, schema: true },
        })
      : [];
  const formRows = new Map(
    rows.map((row) => [
      row.id,
      { name: row.name, template: asProposalTemplate(row.schema) },
    ]),
  );

  const missing = formSchemaIds.find((id) => !formRows.has(id));
  if (missing) {
    throw new NotFoundError('Form schema', missing);
  }

  return formRows;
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
export async function resolveInstanceTemplate(
  {
    instanceData,
    processId,
  }: {
    instanceData: unknown;
    processId: string | null;
  },
  client: DbClient = db,
): Promise<ProposalTemplateSchema | null> {
  const fromInstance = readProposalTemplate(instanceData);

  if (fromInstance) {
    return fromInstance;
  }

  if (!processId) {
    return null;
  }

  const process = await client.query.decisionProcesses.findFirst({
    where: { id: processId },
    columns: { processSchema: true },
  });

  return readProposalTemplate(process?.processSchema);
}
