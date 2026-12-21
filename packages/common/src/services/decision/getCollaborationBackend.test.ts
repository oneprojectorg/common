import type { CollabDocument } from '@op/collab';
import { verifyCollabToken } from '@op/collab/verify';
import {
  TestDecisionsDataManager,
  deleteCollaborationDocument,
  getProposalFieldFragments,
  textFragment,
  writeProposalDocument,
} from '@op/common/testing';
import {
  createCollaborationDocumentVersion,
  createProposal as createProposalRow,
} from '@op/common/testing/data';
import {
  type FakeTipTapCloud,
  installFakeTipTapCloud,
} from '@op/common/testing/mocks/tiptapCloud';
import {
  ProposalStatus,
  collaborationDocumentVersions,
  profiles,
  proposals,
} from '@op/db/schema';
import { db, eq } from '@op/db/test';
import { createPublicKey, verify } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getCollabToken } from './getCollabToken';
import { getFragmentTextFromTipTapDoc } from './getFragmentTextFromTipTapDoc';
import { getProposal } from './getProposal';
import { getProposalDocumentsContent } from './getProposalDocumentsContent';
import { parseProposalData } from './proposalDataSchema';
import { submitProposal } from './submitProposal';
import type { FormJsonSchema } from './types';

// TipTap Cloud is the fake behind `fetch`: tests cannot reach the real one.
let tipTap: FakeTipTapCloud;
beforeAll(() => {
  tipTap = installFakeTipTapCloud();
});
afterAll(() => {
  tipTap.restore();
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

const fragments = (values: Record<string, string>) =>
  getProposalFieldFragments({ values });

const EMPTY: CollabDocument = { type: 'doc', content: [] };

describe.concurrent('collaboration backend by collaboration_documents row', () => {
  it('gives every new proposal an empty document row, from the service and from the e2e factory', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, documentName } = await createProposalWithDocument({
      taskId: task.id,
      onTestFinished,
    });
    await expect(getRow(documentName)).resolves.toMatchObject({
      fragmentsJson: {},
    });

    const factoryProposal = await createProposalRow({
      processInstanceId: setup.instance.instance.id,
      submittedByProfileId: setup.organization.profileId,
      proposalData: { title: 'From the e2e factory' },
    });
    onTestFinished(async () => {
      await db.delete(proposals).where(eq(proposals.id, factoryProposal.id));
      await db
        .delete(profiles)
        .where(eq(profiles.id, factoryProposal.profileId));
    });
    const factoryDocumentName = parseProposalData(
      factoryProposal.proposalData,
    ).collaborationDocId;
    if (!factoryDocumentName) {
      throw new Error('The factory proposal has no document');
    }
    deleteDocumentOnFinish(factoryDocumentName, onTestFinished);
    await expect(getRow(factoryDocumentName)).resolves.toMatchObject({
      fragmentsJson: {},
    });
  });

  it('mints a Hocuspocus token for a document with a row and a TipTap token for one without', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, proposal, documentName } = await createProposalWithDocument({
      taskId: task.id,
      onTestFinished,
    });

    const ours = await getCollabToken({
      proposalProfileId: proposal.profileId,
      user: setup.user,
    });
    expect(ours.backend).toBe('hocuspocus');
    expect(verifyCollabToken(ours.token, documentName)).toEqual({
      userId: setup.user.id,
    });

    await deleteCollaborationDocument({ name: documentName });
    const tipTapToken = await getCollabToken({
      proposalProfileId: proposal.profileId,
      user: setup.user,
    });
    expect(tipTapToken.backend).toBe('tiptap');
    expect(() => verifyCollabToken(tipTapToken.token, documentName)).toThrow();
    expect(verifyTipTapToken(tipTapToken.token)).toMatchObject({
      iss: 'test-tiptap-env',
      aud: ['Documents'],
      sub: setup.user.id,
      permissions: [{ action: 'Documents:Write', resource: documentName }],
    });
  });

  it('reads a mixed list in one call: our live and versioned rows from Postgres, the rest from TipTap at their versions', async ({
    task,
    onTestFinished,
  }) => {
    const ourLive = await createProposalWithDocument({
      taskId: task.id,
      onTestFinished,
    });
    await writeProposalDocument({
      proposalId: ourLive.proposal.id,
      values: { title: 'Ours live' },
    });
    const ourVersioned = await createProposalWithDocument({
      taskId: task.id,
      onTestFinished,
    });
    await writeProposalDocument({
      proposalId: ourVersioned.proposal.id,
      values: { title: 'Ours edited' },
    });
    const ourVersion = await createCollaborationDocumentVersion({
      name: ourVersioned.documentName,
      fragments: fragments({ title: 'Ours submitted' }),
    });
    const [tipTapLive, tipTapVersioned, tipTapMissing] = await Promise.all(
      [1, 2, 3].map(async () => {
        const created = await createProposalWithDocument({
          taskId: task.id,
          onTestFinished,
        });
        await deleteCollaborationDocument({ name: created.documentName });
        return created;
      }),
    );
    if (!tipTapLive || !tipTapVersioned || !tipTapMissing) {
      throw new Error('Expected three TipTap proposals');
    }
    tipTap.setDocument(
      tipTapLive.documentName,
      fragments({ title: 'TipTap live' }),
    );
    tipTap.setDocument(
      tipTapVersioned.documentName,
      fragments({ title: 'TipTap edited' }),
    );
    tipTap.setVersion(
      tipTapVersioned.documentName,
      2,
      fragments({ title: 'TipTap version 2' }),
    );

    const content = await getProposalDocumentsContent(
      [
        { proposal: ourLive.proposal },
        {
          proposal: ourVersioned.proposal,
          collaborationDocVersionId: ourVersion.id,
        },
        { proposal: tipTapLive.proposal },
        { proposal: tipTapVersioned.proposal, collaborationDocVersionId: 2 },
        { proposal: tipTapMissing.proposal },
      ].map(({ proposal, collaborationDocVersionId }) => ({
        id: proposal.id,
        proposalData: proposal.proposalData,
        formSchema: proposalTemplate,
        collaborationDocVersionId,
      })),
      { onFetchError: 'unavailable' },
    );

    const titleOf = (proposalId: string) => {
      const entry = content.get(proposalId);
      return entry?.type === 'json'
        ? getFragmentTextFromTipTapDoc(entry.fragments.title)
        : entry?.type;
    };
    expect(titleOf(ourLive.proposal.id)).toBe('Ours live');
    expect(titleOf(ourVersioned.proposal.id)).toBe('Ours submitted');
    expect(titleOf(tipTapLive.proposal.id)).toBe('TipTap live');
    expect(titleOf(tipTapVersioned.proposal.id)).toBe('TipTap version 2');
    expect(titleOf(tipTapMissing.proposal.id)).toBe('unavailable');
    expect(content.get(ourLive.proposal.id)).toEqual({
      type: 'json',
      fragments: {
        title: textFragment('Ours live'),
        budget: EMPTY,
        summary: EMPTY,
      },
    });

    const tipTapReads = tipTap.requests.filter((request) =>
      [ourLive, ourVersioned, tipTapLive, tipTapVersioned].some(
        ({ documentName }) => request.includes(documentName),
      ),
    );
    expect(tipTapReads.sort()).toEqual(
      [
        `GET /api/documents/${tipTapLive.documentName}?format=json&fragment=title&fragment=budget&fragment=summary`,
        `GET /api/documents/${tipTapVersioned.documentName}?format=json&fragment=title&fragment=budget&fragment=summary&version=2`,
      ].sort(),
    );
  });

  it('serves the viewer a TipTap document at its stamped TipTap version', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, proposal, documentName } = await createProposalWithDocument({
      taskId: task.id,
      onTestFinished,
    });
    await deleteCollaborationDocument({ name: documentName });
    tipTap.setDocument(documentName, fragments({ summary: 'Edited later' }));
    tipTap.setVersion(documentName, 3, fragments({ summary: 'Submitted' }));
    await db
      .update(proposals)
      .set({
        status: ProposalStatus.SUBMITTED,
        proposalData: {
          ...parseProposalData(proposal.proposalData),
          collaborationDocVersionId: 3,
        },
      })
      .where(eq(proposals.id, proposal.id));

    const viewed = await getProposal({
      profileId: proposal.profileId,
      user: setup.user,
    });

    if (viewed.documentContent?.type !== 'json') {
      throw new Error('Expected JSON document content');
    }
    expect(
      getFragmentTextFromTipTapDoc(viewed.documentContent.fragments.summary),
    ).toBe('Submitted');
  });

  it('submits a TipTap document as a TipTap version and writes formData from that version', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, proposal, documentName } = await createProposalWithDocument({
      taskId: task.id,
      onTestFinished,
    });
    await deleteCollaborationDocument({ name: documentName });
    tipTap.setDocument(
      documentName,
      fragments({
        title: 'Garden plan',
        budget: '{"amount":500,"currency":"USD"}',
        summary: 'Plant ten trees',
      }),
    );

    await submitProposal({
      data: { proposalId: proposal.id },
      authUserId: setup.user.id,
    });

    const stored = parseProposalData(
      (await db.query.proposals.findFirst({ where: { id: proposal.id } }))
        ?.proposalData,
    );
    expect(stored.collaborationDocVersionId).toBe(1);
    expect(stored.formData).toEqual({
      title: 'Garden plan',
      budget: { amount: 500, currency: 'USD' },
      summary: 'Plant ten trees',
    });
    expect(
      tipTap.requests.filter((request) => request.includes(documentName)),
    ).toEqual(
      expect.arrayContaining([
        `POST /api/documents/${documentName}/versions`,
        `GET /api/documents/${documentName}?format=json&fragment=title&fragment=budget&fragment=summary&version=1`,
      ]),
    );
    // Neither a row nor a version of ours was made for it.
    await expect(getRow(documentName)).resolves.toBeUndefined();
  });

  it('submits our document as our version, without calling TipTap', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, proposal, documentName } = await createProposalWithDocument({
      taskId: task.id,
      onTestFinished,
    });
    await writeProposalDocument({
      proposalId: proposal.id,
      values: { title: 'Garden plan' },
    });

    await submitProposal({
      data: { proposalId: proposal.id },
      authUserId: setup.user.id,
    });

    const stored = parseProposalData(
      (await db.query.proposals.findFirst({ where: { id: proposal.id } }))
        ?.proposalData,
    );
    const row = await getRow(documentName);
    const [version] = await db
      .select({ id: collaborationDocumentVersions.id })
      .from(collaborationDocumentVersions)
      .where(eq(collaborationDocumentVersions.documentId, row?.id ?? ''));
    expect(stored.collaborationDocVersionId).toBe(version?.id);
    expect(
      tipTap.requests.filter((request) => request.includes(documentName)),
    ).toEqual([]);
  });
});

async function createProposalWithDocument({
  taskId,
  onTestFinished,
}: {
  taskId: string;
  onTestFinished: (cleanup: () => void | Promise<void>) => void;
}) {
  const testData = new TestDecisionsDataManager(taskId, onTestFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    proposalTemplate,
  });
  const proposal = await testData.createProposal({
    userEmail: setup.userEmail,
    processInstanceId: setup.instance.instance.id,
    proposalData: { title: 'Garden plan' },
  });
  const documentName = parseProposalData(
    proposal.proposalData,
  ).collaborationDocId;
  if (!documentName) {
    throw new Error('Proposal has no collaboration document');
  }
  deleteDocumentOnFinish(documentName, onTestFinished);
  return { setup, proposal, documentName };
}

function deleteDocumentOnFinish(
  documentName: string,
  onTestFinished: (cleanup: () => void | Promise<void>) => void,
) {
  onTestFinished(() => deleteCollaborationDocument({ name: documentName }));
}

function getRow(documentName: string) {
  return db.query.collaborationDocuments.findFirst({
    where: { name: documentName },
    columns: { id: true, fragmentsJson: true },
  });
}

/** The payload of an ES256 token signed with `TIPTAP_PRIVATE_KEY`; throws on a bad signature. */
function verifyTipTapToken(token: string): unknown {
  const privateKey = process.env.TIPTAP_PRIVATE_KEY;
  if (!privateKey) {
    throw new Error('TIPTAP_PRIVATE_KEY is not set');
  }
  const [header, payload, signature] = token.split('.');
  if (!header || !payload || !signature) {
    throw new Error('Not a JWT');
  }
  expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toMatchObject(
    { alg: 'ES256' },
  );
  const isValid = verify(
    'sha256',
    Buffer.from(`${header}.${payload}`),
    { key: createPublicKey(privateKey), dsaEncoding: 'ieee-p1363' },
    Buffer.from(signature, 'base64url'),
  );
  if (!isValid) {
    throw new Error('Invalid TipTap token signature');
  }
  return JSON.parse(Buffer.from(payload, 'base64url').toString());
}
