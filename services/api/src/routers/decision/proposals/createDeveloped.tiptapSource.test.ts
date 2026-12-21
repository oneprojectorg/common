import { textFragment } from '@op/collab/testing';
import { type PhaseInstanceData, getInstancePhases } from '@op/common';
import {
  TestDecisionsDataManager,
  createDevelopPhaseSetup,
  syncPhaseRows,
} from '@op/common/testing';
import {
  type FakeTipTapCloud,
  installFakeTipTapCloud,
} from '@op/common/testing/mocks/tiptapCloud';
import {
  collaborationDocuments,
  processInstances,
  proposals,
} from '@op/db/schema';
import { db, eq } from '@op/db/test';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  attachFormSchema,
  insertFormSchema,
  setPhaseFormSchema,
} from '../../../test/helpers/formSchemaTestUtils';

// The real document store, without the Hocuspocus service behind the flush.
vi.mock('@op/collab', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@op/collab')>()),
  flushDocuments: vi.fn(async () => {}),
}));

// With `isolate: false`, modules an earlier file loaded keep the mock
// `@op/collab`; load fresh ones that use the real store, and drop them after.
// TipTap Cloud is the fake behind `fetch`: tests cannot reach the real one.
let common: typeof import('@op/common');
let tipTap: FakeTipTapCloud;
beforeAll(async () => {
  vi.resetModules();
  common = await import('@op/common');
  tipTap = installFakeTipTapCloud();
});
afterAll(() => {
  tipTap.restore();
  vi.resetModules();
});

const sourceFormSchema = {
  type: 'object',
  'x-field-order': ['title', 'summary'],
  properties: {
    title: { type: 'string', title: 'Title', 'x-format': 'short-text' },
    summary: { type: 'string', title: 'Summary', 'x-format': 'long-text' },
  },
};

const entryFormSchema = {
  type: 'object',
  'x-field-order': ['title', 'description'],
  properties: {
    title: { type: 'string', title: 'Title', 'x-format': 'short-text' },
    description: {
      type: 'string',
      title: 'Description',
      'x-format': 'long-text',
    },
  },
};

describe.concurrent('createDevelopedProposal from a TipTap Cloud source', () => {
  it('copies the source at its TipTap version from TipTap into a new row of ours', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, source } = await createDevelopPhaseSetup({
      testData,
    });
    const sourceDocumentName = `proposal-${source.id}`;
    // A source from before the move: no row, a TipTap version stamp.
    await db
      .delete(collaborationDocuments)
      .where(eq(collaborationDocuments.name, sourceDocumentName));
    await db
      .update(proposals)
      .set({
        proposalData: {
          collaborationDocId: sourceDocumentName,
          collaborationDocVersionId: 2,
        },
      })
      .where(eq(proposals.id, source.id));
    tipTap.setDocument(sourceDocumentName, {
      title: textFragment('Edited after submit'),
      summary: textFragment('Edited summary'),
    });
    tipTap.setVersion(sourceDocumentName, 2, {
      title: textFragment('Submitted title'),
      summary: textFragment('Submitted summary'),
    });
    await configureSourceToEntryPrefill({ instanceId, sourceId: source.id });

    const draft = await common.createDevelopedProposal({
      data: {
        processInstanceId: instanceId,
        sourceProposalIds: [source.id],
        proposalData: {},
      },
      user: setup.user,
    });
    testData.trackProfileForCleanup(draft.profileId);
    const entryDocumentName = `proposal-${draft.id}`;
    onTestFinished(async () => {
      await db
        .delete(collaborationDocuments)
        .where(eq(collaborationDocuments.name, entryDocumentName));
    });

    expect(draft.profile.name).toBe('Submitted title');
    const entry = await db.query.collaborationDocuments.findFirst({
      where: { name: entryDocumentName },
      columns: { fragmentsJson: true },
    });
    expect(entry?.fragmentsJson).toEqual({
      title: textFragment('Submitted title'),
      description: textFragment('Submitted summary'),
    });
    expect(
      tipTap.requests.filter((request) => request.includes(sourceDocumentName)),
    ).toContain(
      `GET /api/documents/${sourceDocumentName}?format=yjs&version=2`,
    );
    // The source stays a TipTap document.
    await expect(
      db.query.collaborationDocuments.findFirst({
        where: { name: sourceDocumentName },
      }),
    ).resolves.toBeUndefined();
    expect(
      tipTap.requests.some((request) => request.includes(entryDocumentName)),
    ).toBe(false);
  });
});

/** Gives the source and the develop phase forms, and maps title and summary across. */
async function configureSourceToEntryPrefill({
  instanceId,
  sourceId,
}: {
  instanceId: string;
  sourceId: string;
}) {
  const [sourceRow, entryRow] = await Promise.all([
    insertFormSchema({
      processInstanceId: instanceId,
      name: 'Source',
      schema: sourceFormSchema,
    }),
    insertFormSchema({
      processInstanceId: instanceId,
      name: 'Entry',
      schema: entryFormSchema,
    }),
  ]);
  await attachFormSchema(sourceId, sourceRow.id);

  const instance = await db.query.processInstances.findFirst({
    where: { id: instanceId },
    columns: { instanceData: true },
  });
  const instanceData = instance?.instanceData;
  if (!instanceData) {
    throw new Error(`Instance ${instanceId} has no instanceData`);
  }
  const developPrefillMappings: PhaseInstanceData['developPrefillMappings'] = [
    {
      from: { type: 'proposal', phaseId: 'initial' },
      to: { type: 'proposal', phaseId: 'final' },
      fields: [
        { from: 'title', to: 'title' },
        { from: 'summary', to: 'description' },
      ],
    },
  ];
  const phases = getInstancePhases(instanceData).map((phase) =>
    phase.phaseId === 'final' ? { ...phase, developPrefillMappings } : phase,
  );
  await db
    .update(processInstances)
    .set({ instanceData: { ...instanceData, phases } })
    .where(eq(processInstances.id, instanceId));
  await syncPhaseRows(instanceId, phases);
  await setPhaseFormSchema({
    instanceId,
    phaseId: 'final',
    formSchemaId: entryRow.id,
  });
}
