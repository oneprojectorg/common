import {
  createCollaborationDocument,
  deleteCollaborationDocument,
  getProposalFieldFragments,
  textFragment,
} from '@op/common/testing';
import {
  type FakeTipTapCloud,
  installFakeTipTapCloud,
} from '@op/common/testing/mocks/tiptapCloud';
import { logger } from '@op/logging';
import { randomUUID } from 'node:crypto';
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  onTestFinished,
} from 'vitest';

import { getProposalDocumentsContent } from './getProposalDocumentsContent';
import type { FormJsonSchema } from './types';

const titleAndSummary: FormJsonSchema = {
  type: 'object',
  properties: {
    title: { type: 'string', 'x-format': 'short-text' },
    summary: { type: 'string', 'x-format': 'long-text' },
  },
};

const budgetOnly: FormJsonSchema = {
  type: 'object',
  properties: {
    budget: { type: 'string', 'x-format': 'short-text' },
  },
};

// A document without a row is on TipTap Cloud; the fake answers 404 for one it
// does not hold, as TipTap does.
let tipTapCloud: FakeTipTapCloud;
beforeAll(() => {
  tipTapCloud = installFakeTipTapCloud();
});
afterAll(() => {
  tipTapCloud.restore();
});

describe('getProposalDocumentsContent', () => {
  it('gives each proposal exactly the fragments of its own template', async () => {
    const firstDocId = await createDocument({
      title: 'First',
      summary: 'First body',
      budget: 'not in the template',
    });
    const secondDocId = await createDocument({ budget: '300' });

    const documents = await getProposalDocumentsContent([
      {
        id: 'first',
        proposalData: { collaborationDocId: firstDocId },
        formSchema: titleAndSummary,
      },
      {
        id: 'second',
        proposalData: { collaborationDocId: secondDocId },
        formSchema: budgetOnly,
      },
    ]);

    expect(documents.get('first')).toEqual({
      type: 'json',
      fragments: {
        title: textFragment('First'),
        summary: textFragment('First body'),
      },
    });
    expect(documents.get('second')).toEqual({
      type: 'json',
      fragments: { budget: textFragment('300') },
    });
  });

  it('reads the default fragment of a proposal without a template', async () => {
    const docId = await createDocument({ default: 'Legacy body' });

    const documents = await getProposalDocumentsContent([
      { id: 'legacy', proposalData: { collaborationDocId: docId } },
    ]);

    expect(documents.get('legacy')).toEqual({
      type: 'json',
      fragments: { default: textFragment('Legacy body') },
    });
  });

  it('returns a legacy description as HTML', async () => {
    const documents = await getProposalDocumentsContent([
      { id: 'html', proposalData: { description: '<p>Old</p>' } },
    ]);

    expect(documents.get('html')).toEqual({
      type: 'html',
      content: '<p>Old</p>',
    });
  });

  it('omits a proposal whose saved version is missing and logs the misses once', async () => {
    const presentDocId = await createDocument({ title: 'Present' });
    const firstMissingDocId = await createDocument({ title: 'Unversioned' });
    const secondMissingDocId = await createDocument({ title: 'Unversioned' });

    const documents = await getProposalDocumentsContent([
      {
        id: 'present',
        proposalData: { collaborationDocId: presentDocId },
        formSchema: titleAndSummary,
      },
      {
        id: 'missing-1',
        proposalData: { collaborationDocId: firstMissingDocId },
        formSchema: titleAndSummary,
        collaborationDocVersionId: randomUUID(),
      },
      {
        id: 'missing-2',
        proposalData: { collaborationDocId: secondMissingDocId },
        formSchema: titleAndSummary,
        collaborationDocVersionId: randomUUID(),
      },
    ]);

    expect([...documents.keys()]).toEqual(['present']);
    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      'Failed to read collaboration documents',
      {
        missingCount: 2,
        collaborationDocIds: [firstMissingDocId, secondMissingDocId],
      },
    );
  });

  it('marks a proposal whose saved version is missing as unavailable when asked', async () => {
    const docId = await createDocument({ title: 'Unversioned' });

    const documents = await getProposalDocumentsContent(
      [
        {
          id: 'missing',
          proposalData: { collaborationDocId: docId },
          formSchema: titleAndSummary,
          collaborationDocVersionId: randomUUID(),
        },
      ],
      { onFetchError: 'unavailable' },
    );

    expect(documents.get('missing')).toEqual({ type: 'unavailable' });
  });

  it('omits a document with no row that TipTap Cloud does not hold, or marks it unavailable when asked', async () => {
    const docId = `proposal-${randomUUID()}`;
    const request = {
      id: 'tiptap-missing',
      proposalData: { collaborationDocId: docId },
      formSchema: titleAndSummary,
    };

    const omitted = await getProposalDocumentsContent([request]);
    const marked = await getProposalDocumentsContent([request], {
      onFetchError: 'unavailable',
    });

    expect(omitted.has('tiptap-missing')).toBe(false);
    expect(marked.get('tiptap-missing')).toEqual({ type: 'unavailable' });
    expect(logger.error).toHaveBeenCalledWith(
      'Failed to fetch TipTap document',
      expect.objectContaining({ collaborationDocId: docId }),
    );
  });

  it('does not log when every document is present', async () => {
    const docId = await createDocument({ title: 'Present' });

    await getProposalDocumentsContent([
      {
        id: 'present',
        proposalData: { collaborationDocId: docId },
        formSchema: titleAndSummary,
      },
    ]);

    expect(logger.error).not.toHaveBeenCalled();
  });
});

/** A document row with these fields, deleted when the test ends. */
async function createDocument(values: Record<string, string>) {
  const { name } = await createCollaborationDocument({
    fragments: getProposalFieldFragments({ values }),
  });
  onTestFinished(() => deleteCollaborationDocument({ name }));
  return name;
}
