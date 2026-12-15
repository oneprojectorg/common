import { mockCollab } from '@op/collab/testing';
import { type ProposalTemplateSchema, getInstancePhases } from '@op/common';
import { loadPhaseRows, syncPhaseRows } from '@op/common/testing';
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

/** Links one more proposal form to a phase and leaves its pointer as it is. */
export const insertPhaseFormLink = async ({
  instanceId,
  phaseId,
  formSchemaId,
}: {
  instanceId: string;
  phaseId: string;
  formSchemaId: string;
}) => {
  await db.insert(processPhaseFormSchemas).values({
    processPhaseId: await getPhaseRowId({ instanceId, phaseId }),
    formSchemaId,
    type: ProcessPhaseFormSchemaType.PROPOSAL,
  });
};

/** Points a phase row at a form in its data only, with no link, as a row the copy script has not reached. */
export const setPhaseFormPointerWithoutLink = async ({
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

const getPhaseRowId = async ({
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

/** Points the instance's current phase at a form schema row, as a setup script does. */
export const setCurrentPhaseFormSchema = async (
  instanceId: string,
  formSchemaId: string,
) => {
  const instance = await db.query.processInstances.findFirst({
    where: { id: instanceId },
    columns: { instanceData: true, currentStateId: true },
  });
  if (!instance?.instanceData || !instance.currentStateId) {
    throw new Error(`Instance ${instanceId} has no current phase`);
  }
  const { instanceData, currentStateId } = instance;
  const phases = getInstancePhases(instanceData).map((phase) =>
    phase.phaseId === currentStateId ? { ...phase, formSchemaId } : phase,
  );
  await db
    .update(processInstances)
    .set({ instanceData: { ...instanceData, phases } })
    .where(eq(processInstances.id, instanceId));
  await syncPhaseRows(instanceId, phases);
};

/** Points the current blob phase of a decision with no phase rows at a form, as data written before the link table holds it. */
export const setCurrentBlobPhaseFormSchema = async (
  instanceId: string,
  formSchemaId: string,
) => {
  const instance = await db.query.processInstances.findFirst({
    where: { id: instanceId },
    columns: { instanceData: true, currentStateId: true },
  });
  if (!instance?.instanceData || !instance.currentStateId) {
    throw new Error(`Instance ${instanceId} has no current phase`);
  }
  const { instanceData, currentStateId } = instance;
  const phases = getInstancePhases(instanceData).map((phase) =>
    phase.phaseId === currentStateId ? { ...phase, formSchemaId } : phase,
  );
  await db
    .update(processInstances)
    .set({ instanceData: { ...instanceData, phases } })
    .where(eq(processInstances.id, instanceId));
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
