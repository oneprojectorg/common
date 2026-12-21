import { getFragmentsJson } from '@op/collab/fragments';
import {
  TestDecisionsDataManager,
  TestReviewsDataManager,
  createRevisionRequest,
  getLatestProposalHistoryId,
} from '@op/common/testing';
import {
  CollaborationDocumentVersionKind,
  ProposalReviewAssignmentStatus,
  ProposalStatus,
  collaborationDocumentVersions,
  collaborationDocuments,
  proposalHistory,
  proposals,
} from '@op/db/schema';
import { asc, db, eq } from '@op/db/test';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { getFragmentTextFromTipTapDoc } from './getFragmentTextFromTipTapDoc';
import type { FormJsonSchema } from './types';

// The real document store, without the Hocuspocus service behind the flush.
vi.mock('@op/collab', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@op/collab')>()),
  flushDocuments: vi.fn(async () => {}),
}));

// With `isolate: false`, modules an earlier file loaded keep the mock
// `@op/collab`; load fresh ones that use the real store, and drop them after.
// The fixtures stay on the shared modules: the setup file initialized them.
let common: typeof import('@op/common');
let collab: typeof import('@op/collab');
beforeAll(async () => {
  vi.resetModules();
  [common, collab] = await Promise.all([
    import('@op/common'),
    import('@op/collab'),
  ]);
});
afterAll(() => {
  vi.resetModules();
});

const proposalTemplate: FormJsonSchema = {
  type: 'object',
  required: ['title'],
  'x-field-order': ['title', 'budget', 'summary'],
  properties: {
    title: { type: 'string', title: 'Title', 'x-format': 'short-text' },
    budget: {
      type: 'object',
      title: 'Budget',
      'x-format': 'money',
      properties: {
        amount: { type: 'number' },
        currency: { type: 'string', default: 'USD' },
      },
    },
    summary: { type: 'string', title: 'Summary', 'x-format': 'long-text' },
  },
};

const SUBMITTED_FIELDS = {
  title: 'Garden plan',
  budget: '{"amount":500,"currency":"USD"}',
  summary: 'Plant ten trees',
};
const EDITED_FIELDS = {
  title: 'Garden plan',
  budget: '{"amount":900,"currency":"USD"}',
  summary: 'Plant forty trees',
};

describe.concurrent('proposal versions in the document store', () => {
  it('saves the submitted version, points the proposal at it and snapshots it in history', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, proposal, documentName } = await createSubmittableProposal({
      taskId: task.id,
      onTestFinished,
    });
    await seedLiveDocument(documentName, SUBMITTED_FIELDS);

    await common.submitProposal({
      data: { proposalId: proposal.id },
      authUserId: setup.user.id,
    });

    const [version, ...others] = await listVersions(documentName);
    expect(others).toHaveLength(0);
    const live = await getLiveDocument(documentName);
    expect(version).toMatchObject({
      documentId: live.id,
      number: 1,
      kind: CollaborationDocumentVersionKind.SUBMITTED,
      fragmentsJson: live.fragmentsJson,
      createdByProfileId: await getProfileId(setup.user.id),
    });
    expect(Buffer.from(version?.state ?? [])).toEqual(Buffer.from(live.state));

    const stored = await getProposalData(proposal.id);
    expect(stored.collaborationDocVersionId).toBe(version?.id);
    expect(stored.formData).toEqual({
      title: 'Garden plan',
      budget: { amount: 500, currency: 'USD' },
      summary: 'Plant ten trees',
    });

    const history = await getLatestHistoryData(proposal.id);
    expect(history.collaborationDocVersionId).toBe(version?.id);
    expect(history.formData).toEqual(stored.formData);
  });

  it('serves the pinned version to the viewer after a live edit, while pricing and an update checkpoint read the edit', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, proposal, documentName } = await createSubmittableProposal({
      taskId: task.id,
      onTestFinished,
    });
    await seedLiveDocument(documentName, SUBMITTED_FIELDS);
    await common.submitProposal({
      data: { proposalId: proposal.id },
      authUserId: setup.user.id,
    });
    const submittedVersionId = (await getProposalData(proposal.id))
      .collaborationDocVersionId;

    // What the Hocuspocus service does when the author keeps typing.
    await editLiveDocument(documentName, EDITED_FIELDS);

    await expect(viewFields(proposal.profileId, setup.user)).resolves.toEqual({
      budget: SUBMITTED_FIELDS.budget,
      summary: SUBMITTED_FIELDS.summary,
    });
    await expect(priceBudget(proposal.id)).resolves.toBe(900);

    const updated = await common.updateProposal({
      proposalId: proposal.id,
      data: {
        proposalData: common.parseProposalData(
          (await getProposalRow(proposal.id)).proposalData,
        ),
        checkpointVersion: { type: 'update' },
      },
      user: setup.user,
    });

    const versions = await listVersions(documentName);
    expect(versions.map(({ number, kind }) => ({ number, kind }))).toEqual([
      { number: 1, kind: CollaborationDocumentVersionKind.SUBMITTED },
      { number: 2, kind: CollaborationDocumentVersionKind.UPDATED },
    ]);
    expect(versions[0]?.id).toBe(submittedVersionId);
    expect(versions[1]?.fragmentsJson).toEqual(
      (await getLiveDocument(documentName)).fragmentsJson,
    );

    const updatedData = common.parseProposalData(updated.proposalData);
    expect(updatedData.collaborationDocVersionId).toBe(versions[1]?.id);
    expect(updatedData.formData).toEqual({
      title: 'Garden plan',
      budget: { amount: 900, currency: 'USD' },
      summary: 'Plant forty trees',
    });
    await expect(viewFields(proposal.profileId, setup.user)).resolves.toEqual({
      budget: EDITED_FIELDS.budget,
      summary: EDITED_FIELDS.summary,
    });
  });

  it('serves live content for a TipTap version number on a document that has a row', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, proposal, documentName } = await createSubmittableProposal({
      taskId: task.id,
      onTestFinished,
    });
    await seedLiveDocument(documentName, SUBMITTED_FIELDS);
    await common.submitProposal({
      data: { proposalId: proposal.id },
      authUserId: setup.user.id,
    });
    await editLiveDocument(documentName, EDITED_FIELDS);
    await setVersionPointer(proposal.id, 7);

    await expect(viewFields(proposal.profileId, setup.user)).resolves.toEqual({
      budget: EDITED_FIELDS.budget,
      summary: EDITED_FIELDS.summary,
    });
  });

  it('serves no content for a version of another document', async ({
    task,
    onTestFinished,
  }) => {
    const first = await createSubmittableProposal({
      taskId: task.id,
      onTestFinished,
    });
    const second = await createSubmittableProposal({
      taskId: task.id,
      onTestFinished,
    });
    await seedLiveDocument(first.documentName, SUBMITTED_FIELDS);
    await seedLiveDocument(second.documentName, EDITED_FIELDS);
    await common.submitProposal({
      data: { proposalId: first.proposal.id },
      authUserId: first.setup.user.id,
    });
    const [firstVersion] = await listVersions(first.documentName);
    await db
      .update(proposals)
      .set({ status: ProposalStatus.SUBMITTED })
      .where(eq(proposals.id, second.proposal.id));
    await setVersionPointer(second.proposal.id, firstVersion?.id ?? '');

    const viewed = await common.getProposal({
      profileId: second.proposal.profileId,
      user: second.setup.user,
    });

    expect(viewed.documentContent).toEqual({ type: 'unavailable' });
  });

  it('saves a version of the empty document when nothing was typed before submit', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, proposal, documentName } = await createSubmittableProposal({
      taskId: task.id,
      onTestFinished,
      template: { ...proposalTemplate, required: [] },
    });

    const submitted = await common.submitProposal({
      data: { proposalId: proposal.id },
      authUserId: setup.user.id,
    });

    expect(submitted.status).toBe(ProposalStatus.SUBMITTED);
    const [version, ...others] = await listVersions(documentName);
    expect(others).toHaveLength(0);
    expect(version?.fragmentsJson).toEqual({});
    const stored = await getProposalData(proposal.id);
    expect(stored.collaborationDocVersionId).toBe(version?.id);
    expect(stored.formData).toEqual({});
  });

  it('saves a resubmitted version on revision and snapshots it for the reviewers', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const context = await testData.createContext();
    const author = await new TestDecisionsDataManager(
      `${task.id}-author`,
      onTestFinished,
    ).createMemberUser({
      organization: context.organization,
      instanceProfileIds: [context.instance.profileId],
    });
    const created = await testData.createReviewAssignment({
      context,
      author,
      title: 'Garden plan',
      status: ProposalReviewAssignmentStatus.AWAITING_AUTHOR_REVISION,
    });
    await createRevisionRequest({
      assignmentId: created.assignment.id,
      requestComment: 'Please add the budget.',
    });
    const documentName = `proposal-${created.proposal.id}`;
    await seedLiveDocument(documentName, EDITED_FIELDS);
    deleteDocumentOnFinish(documentName, onTestFinished);
    const originalHistoryId = await getLatestProposalHistoryId({
      proposalId: created.proposal.id,
    });

    const result = await common.submitProposalRevision({
      proposalId: created.proposal.id,
      note: 'Added the budget.',
      user: author.user,
    });

    const [version, ...others] = await listVersions(documentName);
    expect(others).toHaveLength(0);
    expect(version).toMatchObject({
      number: 1,
      kind: CollaborationDocumentVersionKind.RESUBMITTED,
      createdByProfileId: author.profileId,
    });

    const stored = await getProposalData(created.proposal.id);
    expect(stored.collaborationDocVersionId).toBe(version?.id);
    expect(stored.formData).toEqual({
      title: 'Garden plan',
      budget: { amount: 900, currency: 'USD' },
      summary: 'Plant forty trees',
    });

    expect(result.proposalHistoryId).not.toBe(originalHistoryId);
    const history = await db.query.proposalHistory.findFirst({
      where: { historyId: result.proposalHistoryId },
    });
    expect(
      common.parseProposalData(history?.proposalData).collaborationDocVersionId,
    ).toBe(version?.id);
  });
});

async function createSubmittableProposal({
  taskId,
  onTestFinished,
  template = proposalTemplate,
}: {
  taskId: string;
  onTestFinished: Parameters<typeof deleteDocumentOnFinish>[1];
  template?: FormJsonSchema;
}) {
  const testData = new TestDecisionsDataManager(taskId, onTestFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    proposalTemplate: template,
  });
  const proposal = await testData.createProposal({
    userEmail: setup.userEmail,
    processInstanceId: setup.instance.instance.id,
    proposalData: { title: 'Garden plan' },
  });
  const documentName = common.parseProposalData(
    proposal.proposalData,
  ).collaborationDocId;
  if (!documentName) {
    throw new Error('Proposal has no collaboration document');
  }
  deleteDocumentOnFinish(documentName, onTestFinished);
  return { setup, proposal, documentName };
}

function encodeFields(fields: Record<string, string>): Uint8Array {
  const update = collab.encodeFragments({
    copies: [],
    texts: Object.entries(fields).map(([to, text]) => ({ to, text })),
  });
  if (!update) {
    throw new Error('Nothing to encode');
  }
  return update;
}

/** The proposal's row exists from creation: write into it as Hocuspocus does. */
async function seedLiveDocument(
  documentName: string,
  fields: Record<string, string>,
) {
  await getLiveDocument(documentName);
  await editLiveDocument(documentName, fields);
}

async function editLiveDocument(
  documentName: string,
  fields: Record<string, string>,
) {
  const update = encodeFields(fields);
  await db
    .update(collaborationDocuments)
    .set({ state: update, fragmentsJson: getFragmentsJson(update) })
    .where(eq(collaborationDocuments.name, documentName));
}

function deleteDocumentOnFinish(
  documentName: string,
  onTestFinished: (cleanup: () => void | Promise<void>) => void,
) {
  // Deletes the document's versions too.
  onTestFinished(async () => {
    await db
      .delete(collaborationDocuments)
      .where(eq(collaborationDocuments.name, documentName));
  });
}

async function getLiveDocument(documentName: string) {
  const document = await db.query.collaborationDocuments.findFirst({
    where: { name: documentName },
  });
  if (!document) {
    throw new Error(`No document ${documentName}`);
  }
  return document;
}

async function listVersions(documentName: string) {
  const rows = await db
    .select({ version: collaborationDocumentVersions })
    .from(collaborationDocumentVersions)
    .innerJoin(
      collaborationDocuments,
      eq(collaborationDocuments.id, collaborationDocumentVersions.documentId),
    )
    .where(eq(collaborationDocuments.name, documentName))
    .orderBy(asc(collaborationDocumentVersions.number));
  return rows.map(({ version }) => version);
}

async function getProposalRow(proposalId: string) {
  const row = await db.query.proposals.findFirst({
    where: { id: proposalId },
  });
  if (!row) {
    throw new Error(`No proposal ${proposalId}`);
  }
  return row;
}

async function getProposalData(proposalId: string) {
  return common.parseProposalData(
    (await getProposalRow(proposalId)).proposalData,
  );
}

async function getLatestHistoryData(proposalId: string) {
  const historyId = await getLatestProposalHistoryId({ proposalId });
  const [row] = await db
    .select({ proposalData: proposalHistory.proposalData })
    .from(proposalHistory)
    .where(eq(proposalHistory.historyId, historyId));
  return common.parseProposalData(row?.proposalData);
}

async function getProfileId(authUserId: string) {
  const user = await db.query.users.findFirst({
    where: { authUserId },
    columns: { profileId: true },
  });
  return user?.profileId;
}

async function setVersionPointer(
  proposalId: string,
  collaborationDocVersionId: number | string,
) {
  const proposalData = await getProposalData(proposalId);
  await db
    .update(proposals)
    .set({ proposalData: { ...proposalData, collaborationDocVersionId } })
    .where(eq(proposals.id, proposalId));
}

/** The viewer's budget and summary fragments, as text. */
async function viewFields(
  profileId: string,
  user: Parameters<typeof common.getProposal>[0]['user'],
) {
  const viewed = await common.getProposal({ profileId, user });
  if (viewed.documentContent?.type !== 'json') {
    throw new Error('Expected JSON document content');
  }
  const { fragments } = viewed.documentContent;
  return {
    budget: getFragmentTextFromTipTapDoc(fragments.budget),
    summary: getFragmentTextFromTipTapDoc(fragments.summary),
  };
}

async function priceBudget(proposalId: string) {
  const { getProposalCosts } = await import('./getProposalCosts');
  const row = await getProposalRow(proposalId);
  const costs = await getProposalCosts({
    proposals: [{ id: row.id, proposalData: row.proposalData }],
    formSchema: proposalTemplate,
    voterCostField: 'budget',
    unit: { kind: 'currency', code: 'USD' },
  });
  return costs.get(proposalId);
}
