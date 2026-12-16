import { type DbClient, db } from '@op/db/client';
import type { ProcessInstance, Proposal } from '@op/db/schema';

import { NotFoundError, ValidationError } from '../../utils';
import { isFormJsonSchema, readFormJsonSchema } from './readFormJsonSchema';
import type { PhaseInstanceData } from './schemas/instanceData';
import type { FormJsonSchema } from './types';
import { getPhaseFormSchemaId } from './utils/getPhaseFormSchemaId';
import { getPhaseThenPreviousPhases } from './utils/phaseOrder';

export type LegacyFormSchemaSource = Pick<
  ProcessInstance,
  'instanceData' | 'processId'
>;

type FormSchemaRow = { name: string; schema: FormJsonSchema };

type ResolvedPhaseFormSchema = {
  formSchemaId: string | null;
  formSchemaName: string | null;
  schema: FormJsonSchema;
};

/**
 * The form schema of a proposal: the `formSchemaId` row when set, otherwise
 * `instanceData.proposalTemplate`, then the process schema.
 * A missing form schema row throws; there is no fallback to another form.
 * Pass the proposal's own `formSchemaId`, or `null` only to read the legacy
 * instance template on purpose.
 */
export async function resolveProposalFormSchema(
  instanceData: unknown,
  processId: string | null,
  formSchemaId: string | null,
): Promise<FormJsonSchema | null> {
  if (formSchemaId) {
    return getFormJsonSchema(formSchemaId);
  }

  return resolveLegacyInstanceFormSchema({ instanceData, processId });
}

/**
 * The form schema a proposal written in `phaseId` is read under: the phase's
 * proposal form row, else the legacy instance template.
 * `formSchemaId` is null when no row is the source.
 */
export async function resolvePhaseProposalFormSchema({
  instance,
  phaseId,
}: {
  instance: LegacyFormSchemaSource & {
    phases: readonly PhaseInstanceData[];
  };
  phaseId: string;
}): Promise<ResolvedPhaseFormSchema | null> {
  return resolveProposalFormSchemaOfPhase({
    instance,
    phase: instance.phases.find((phase) => phase.phaseId === phaseId),
  });
}

/** The form of the phase, else of the nearest earlier phase that has one, else the instance's. */
export async function resolveEffectiveProposalFormSchema({
  instance,
  phaseId,
}: {
  instance: LegacyFormSchemaSource & {
    phases: readonly PhaseInstanceData[];
  };
  phaseId: string;
}): Promise<ResolvedPhaseFormSchema | null> {
  return resolveProposalFormSchemaOfPhase({
    instance,
    phase: getPhaseThenPreviousPhases({ source: instance, phaseId }).find(
      hasProposalFormLink,
    ),
  });
}

/** List form of `resolveProposalFormSchema`. Returns a lookup by proposal id. */
export async function resolveProposalFormSchemas({
  proposals,
  instance,
}: {
  proposals: ReadonlyArray<Pick<Proposal, 'id' | 'formSchemaId'>>;
  instance: LegacyFormSchemaSource;
}): Promise<(proposalId: string) => FormJsonSchema | null> {
  const formSchemaIds = [
    ...new Set(
      proposals
        .map((proposal) => proposal.formSchemaId)
        .filter((id): id is string => id !== null),
    ),
  ];
  const needsLegacySchema = proposals.some(
    (proposal) => proposal.formSchemaId === null,
  );

  const [formSchemas, legacySchema] = await Promise.all([
    getFormJsonSchemas(formSchemaIds),
    needsLegacySchema ? resolveLegacyInstanceFormSchema(instance) : null,
  ]);

  const schemas = new Map<string, FormJsonSchema | null>();
  for (const proposal of proposals) {
    schemas.set(
      proposal.id,
      proposal.formSchemaId === null
        ? legacySchema
        : getRequired(formSchemas, proposal.formSchemaId),
    );
  }

  return (proposalId) => {
    const schema = schemas.get(proposalId);
    if (schema === undefined) {
      throw new NotFoundError('Proposal', proposalId);
    }

    return schema;
  };
}

async function resolveProposalFormSchemaOfPhase({
  instance,
  phase,
}: {
  instance: LegacyFormSchemaSource;
  phase?: PhaseInstanceData;
}): Promise<ResolvedPhaseFormSchema | null> {
  const formSchemaId = phase
    ? getPhaseFormSchemaId({ phase, type: 'proposal' })
    : null;

  if (formSchemaId) {
    const { name, schema } = await getFormSchemaRow(formSchemaId);
    return { formSchemaId, formSchemaName: name, schema };
  }

  const schema = await resolveLegacyInstanceFormSchema(instance);

  return schema ? { formSchemaId: null, formSchemaName: null, schema } : null;
}

// A phase with two proposal links is still chosen, so `resolveProposalFormSchemaOfPhase` throws for it.
const hasProposalFormLink = (phase: PhaseInstanceData): boolean =>
  (phase.formSchemas ?? []).some(({ type }) => type === 'proposal') ||
  (phase.unlistedProposalFormSchemaIds ?? []).length > 0;

export async function getFormJsonSchemas(
  formSchemaIds: readonly string[],
  client: DbClient = db,
): Promise<ReadonlyMap<string, FormJsonSchema>> {
  const rows = await getFormSchemaRows(formSchemaIds, client);

  return new Map([...rows].map(([id, { schema }]) => [id, schema] as const));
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
      { name: row.name, schema: asFormJsonSchema(row.schema) },
    ]),
  );

  const missing = formSchemaIds.find((id) => !formRows.has(id));
  if (missing) {
    throw new NotFoundError('Form schema', missing);
  }

  return formRows;
}

const getRequired = (
  schemas: ReadonlyMap<string, FormJsonSchema>,
  formSchemaId: string,
): FormJsonSchema => {
  const schema = schemas.get(formSchemaId);
  if (!schema) {
    throw new NotFoundError('Form schema', formSchemaId);
  }

  return schema;
};

async function getFormJsonSchema(
  formSchemaId: string,
): Promise<FormJsonSchema> {
  return (await getFormSchemaRow(formSchemaId)).schema;
}

async function getFormSchemaRow(
  formSchemaId: string,
): Promise<{ name: string; schema: FormJsonSchema }> {
  const row = await db.query.formSchemas.findFirst({
    where: { id: formSchemaId },
    columns: { name: true, schema: true },
  });

  if (!row) {
    throw new NotFoundError('Form schema', formSchemaId);
  }

  return { name: row.name, schema: asFormJsonSchema(row.schema) };
}

const asFormJsonSchema = (schema: unknown): FormJsonSchema => {
  if (!isFormJsonSchema(schema)) {
    throw new ValidationError('Form schema is not a proposal template');
  }

  return schema;
};

/** The legacy `proposalTemplate` of the instance's data, else of its process schema. Not a form row. */
export async function resolveLegacyInstanceFormSchema(
  {
    instanceData,
    processId,
  }: {
    instanceData: unknown;
    processId: string | null;
  },
  client: DbClient = db,
): Promise<FormJsonSchema | null> {
  const fromInstance = readFormJsonSchema(instanceData);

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

  return readFormJsonSchema(process?.processSchema);
}
