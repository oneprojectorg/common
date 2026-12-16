import { mockCollab } from '@op/collab/testing';
import { type ProposalTemplateSchema, getInstancePhases } from '@op/common';
import { loadPhaseRows, setPhaseProposalForm } from '@op/common/testing';
import { db, eq, sql } from '@op/db/client';
import {
  ProcessPhaseFormSchemaType,
  formSchemas,
  processInstances,
  processPhaseFormSchemas,
  processPhases,
  proposals,
} from '@op/db/schema';

/** The instance template: requires a summary, knows nothing of a ballot description. */
export const instanceTemplate: ProposalTemplateSchema = {
  type: 'object',
  required: ['title', 'summary'],
  'x-field-order': ['title', 'summary'],
  properties: {
    title: { type: 'string', title: 'Title', 'x-format': 'short-text' },
    summary: { type: 'string', title: 'Summary', 'x-format': 'long-text' },
  },
};

/** A form schema row's schema: requires a ballot description, has no summary. */
export const entrySchema: ProposalTemplateSchema = {
  type: 'object',
  required: ['title', 'ballotDescription'],
  'x-field-order': ['title', 'ballotDescription'],
  properties: {
    title: { type: 'string', title: 'Title', 'x-format': 'short-text' },
    ballotDescription: {
      type: 'string',
      title: 'Ballot description',
      maxLength: 280,
      'x-format': 'long-text',
    },
  },
};

/** Inserts a `decision_form_schemas` row; the prototype has no write path. */
export async function insertFormSchema(values: {
  processInstanceId: string;
  name: string;
  schema: Record<string, unknown>;
}) {
  const [row] = await db.insert(formSchemas).values(values).returning();
  if (!row) {
    throw new Error('form schema insert returned no row');
  }
  return row;
}

export const loadPhaseFormLinks = (processPhaseId: string) =>
  db.query.processPhaseFormSchemas.findMany({
    where: { processPhaseId },
    columns: { formSchemaId: true, type: true },
  });

/** Links one more form to a phase, as a proposal form unless `type` says otherwise, and keeps its other links. */
export const insertPhaseFormLink = async ({
  instanceId,
  phaseId,
  formSchemaId,
  type = ProcessPhaseFormSchemaType.PROPOSAL,
}: {
  instanceId: string;
  phaseId: string;
  formSchemaId: string;
  type?: ProcessPhaseFormSchemaType;
}) => {
  await db.insert(processPhaseFormSchemas).values({
    processPhaseId: await getPhaseRowId({ instanceId, phaseId }),
    formSchemaId,
    type,
  });
};

/** Writes a `formSchemaId` key into a phase row's data, as rows written before the link table hold it. */
export const setStalePhaseFormKey = async ({
  instanceId,
  phaseId,
  formSchemaId,
}: {
  instanceId: string;
  phaseId: string;
  formSchemaId: string;
}) => {
  await db
    .update(processPhases)
    .set({
      data: sql`${processPhases.data} || ${JSON.stringify({ formSchemaId })}::jsonb`,
    })
    .where(eq(processPhases.id, await getPhaseRowId({ instanceId, phaseId })));
};

/** Writes a proposal form into a phase row's data, as the removed builder input stored it. */
export const setStalePhaseProposalTemplate = async ({
  instanceId,
  phaseId,
  proposalTemplate,
}: {
  instanceId: string;
  phaseId: string;
  proposalTemplate: ProposalTemplateSchema;
}) => {
  await db
    .update(processPhases)
    .set({
      data: sql`${processPhases.data} || ${JSON.stringify({ proposalTemplate })}::jsonb`,
    })
    .where(eq(processPhases.id, await getPhaseRowId({ instanceId, phaseId })));
};

/** Writes a rubric into a phase row's data, as rows saved before the review link hold it. */
export const setStalePhaseRubric = async ({
  instanceId,
  phaseId,
  rubricTemplate,
}: {
  instanceId: string;
  phaseId: string;
  rubricTemplate: Record<string, unknown>;
}) => {
  await db
    .update(processPhases)
    .set({
      data: sql`${processPhases.data} || ${JSON.stringify({ rubricTemplate })}::jsonb`,
    })
    .where(eq(processPhases.id, await getPhaseRowId({ instanceId, phaseId })));
};

/** Writes a rubric into the instance data, as decisions saved before phase rubrics hold it. */
export const setStaleInstanceRubric = async ({
  instanceId,
  rubricTemplate,
}: {
  instanceId: string;
  rubricTemplate: Record<string, unknown>;
}) => {
  await db
    .update(processInstances)
    .set({
      instanceData: sql`${processInstances.instanceData} || ${JSON.stringify({ rubricTemplate })}::jsonb`,
    })
    .where(eq(processInstances.id, instanceId));
};

export const getPhaseRowId = async ({
  instanceId,
  phaseId,
}: {
  instanceId: string;
  phaseId: string;
}) => {
  const row = (await loadPhaseRows(instanceId)).find(
    ({ data, slug }) => (data.phaseId ?? slug) === phaseId,
  );
  if (!row) {
    throw new Error(`Instance ${instanceId} has no row for phase ${phaseId}`);
  }
  return row.id;
};

/** Links a form schema row to the instance's current phase as its proposal form, as a setup script does. */
export const setCurrentPhaseFormSchema = async (
  instanceId: string,
  formSchemaId: string,
) => {
  const { currentStateId } = await loadCurrentPhase(instanceId);
  await setPhaseFormSchema({
    instanceId,
    phaseId: currentStateId,
    formSchemaId,
  });
};

/** Links a form schema row to a phase as its proposal form, in place of its current one. */
export const setPhaseFormSchema = async ({
  instanceId,
  phaseId,
  formSchemaId,
}: {
  instanceId: string;
  phaseId: string;
  formSchemaId: string;
}) => {
  await setPhaseProposalForm({
    processPhaseId: await getPhaseRowId({ instanceId, phaseId }),
    formSchemaId,
  });
};

/** Points the current blob phase of a decision with no phase rows at a form, as data written before the link table holds it. */
export const setCurrentBlobPhaseFormSchema = async (
  instanceId: string,
  formSchemaId: string,
) => {
  const { instanceData, currentStateId } = await loadCurrentPhase(instanceId);
  const phases = getInstancePhases(instanceData).map((phase) =>
    phase.phaseId === currentStateId ? { ...phase, formSchemaId } : phase,
  );
  await db
    .update(processInstances)
    .set({ instanceData: { ...instanceData, phases } })
    .where(eq(processInstances.id, instanceId));
};

const loadCurrentPhase = async (instanceId: string) => {
  const instance = await db.query.processInstances.findFirst({
    where: { id: instanceId },
    columns: { instanceData: true, currentStateId: true },
  });
  if (!instance?.instanceData || !instance.currentStateId) {
    throw new Error(`Instance ${instanceId} has no current phase`);
  }
  return {
    instanceData: instance.instanceData,
    currentStateId: instance.currentStateId,
  };
};

/** Points a proposal at a form schema row, as a manual insert would. */
export async function attachFormSchema(
  proposalId: string,
  formSchemaId: string,
): Promise<void> {
  await db
    .update(proposals)
    .set({ formSchemaId })
    .where(eq(proposals.id, proposalId));
}

/**
 * Points the proposal at its collaboration document and seeds the document's
 * fragments and versions, so submit validates the fragments against the
 * proposal's template.
 */
export async function seedCollabFragments(
  proposalId: string,
  fragments: Record<string, string>,
): Promise<void> {
  const collaborationDocId = `proposal-${proposalId}`;

  await db
    .update(proposals)
    .set({ proposalData: { ...fragments, collaborationDocId } })
    .where(eq(proposals.id, proposalId));

  mockCollab.setDocFragments(collaborationDocId, fragments);
  mockCollab.setVersions(collaborationDocId, [
    { version: 1, createdAt: '2026-03-18T08:50:00.000Z' },
  ]);
}
