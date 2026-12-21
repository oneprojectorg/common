import { mockCollab, textFragment } from '@op/collab/testing';
import { logger } from '@op/logging';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@op/logging', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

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

const newDocId = () => `doc-${randomUUID()}`;

describe('getProposalDocumentsContent', () => {
  beforeEach(() => {
    vi.mocked(logger.error).mockClear();
  });

  it('gives each proposal exactly the fragments of its own template', async () => {
    const firstDocId = newDocId();
    const secondDocId = newDocId();
    mockCollab.setDocFragments(firstDocId, {
      title: 'First',
      summary: 'First body',
      budget: 'not in the template',
    });
    mockCollab.setDocFragments(secondDocId, { budget: '300' });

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
    const docId = newDocId();
    mockCollab.setDocFragments(docId, { default: 'Legacy body' });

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

  it('omits a proposal whose document is missing and logs the misses once', async () => {
    const presentDocId = newDocId();
    mockCollab.setDocFragments(presentDocId, { title: 'Present' });
    const firstMissingDocId = newDocId();
    const secondMissingDocId = newDocId();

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
      },
      {
        id: 'missing-2',
        proposalData: { collaborationDocId: secondMissingDocId },
        formSchema: titleAndSummary,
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

  it('marks a proposal whose document is missing as unavailable when asked', async () => {
    const documents = await getProposalDocumentsContent(
      [
        {
          id: 'missing',
          proposalData: { collaborationDocId: newDocId() },
          formSchema: titleAndSummary,
        },
      ],
      { onFetchError: 'unavailable' },
    );

    expect(documents.get('missing')).toEqual({ type: 'unavailable' });
  });

  it('does not log when every document is present', async () => {
    const docId = newDocId();
    mockCollab.setDocFragments(docId, { title: 'Present' });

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
