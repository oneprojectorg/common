import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./getProposalDocumentsContent', () => ({
  getProposalDocumentsContent: vi.fn(),
}));
vi.mock('@op/collab', () => ({
  flushDocuments: vi.fn(),
  getOwnedDocumentNames: vi.fn(),
}));

import { flushDocuments, getOwnedDocumentNames } from '@op/collab';
import type { AmountUnit } from '@op/types/amountUnit';

import { getProposalCosts, priceProposals } from './getProposalCosts';
import {
  type ProposalDocumentContent,
  getProposalDocumentsContent,
} from './getProposalDocumentsContent';
import type { FormJsonSchema } from './types';

const USD: AmountUnit = { kind: 'currency', code: 'USD' };
const DOTS: AmountUnit = { kind: 'custom', label: 'dots' };

const formSchema: FormJsonSchema = {
  type: 'object',
  properties: {
    title: { type: 'string', 'x-format': 'short-text' },
    budget: {
      type: 'object',
      'x-format': 'money',
      properties: {
        amount: { type: 'number' },
        currency: { type: 'string', default: 'USD' },
      },
    },
    cost: { type: 'number', 'x-unit': DOTS },
  },
};

const getDocuments = vi.mocked(getProposalDocumentsContent);
const flush = vi.mocked(flushDocuments);
const getOwned = vi.mocked(getOwnedDocumentNames);

const fragment = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

describe('getProposalCosts', () => {
  beforeEach(() => {
    getDocuments.mockReset();
    getDocuments.mockResolvedValue(new Map());
    flush.mockReset();
    flush.mockResolvedValue(undefined);
    getOwned.mockReset();
    getOwned.mockImplementation(async (names) => new Set(names));
  });

  it('reads the named field from the snapshot when there is no document', async () => {
    const costs = await getProposalCosts({
      proposals: [
        { id: 'a', proposalData: { budget: { amount: 300, currency: 'USD' } } },
        { id: 'b', proposalData: { cost: 4 } },
        { id: 'c', proposalData: {} },
      ],
      formSchema,
      voterCostField: 'budget',
      unit: USD,
    });

    expect([...costs]).toEqual([
      ['a', 300],
      ['b', null],
      ['c', null],
    ]);
  });

  it('charges a numeric cost field in its own unit', async () => {
    const costs = await getProposalCosts({
      proposals: [
        {
          id: 'a',
          proposalData: { budget: { amount: 900, currency: 'USD' }, cost: 2 },
        },
      ],
      formSchema,
      voterCostField: 'cost',
      unit: DOTS,
    });

    expect(costs.get('a')).toBe(2);
  });

  it('prefers the live document value over the snapshot', async () => {
    getDocuments.mockResolvedValue(
      new Map<string, ProposalDocumentContent>([
        ['a', { type: 'json', fragments: { cost: fragment('5') } }],
        [
          'b',
          {
            type: 'json',
            fragments: {
              budget: fragment(
                JSON.stringify({ amount: 900, currency: 'USD' }),
              ),
            },
          },
        ],
      ]),
    );

    expect(
      (
        await getProposalCosts({
          proposals: [{ id: 'a', proposalData: { cost: 2 } }],
          formSchema,
          voterCostField: 'cost',
          unit: DOTS,
        })
      ).get('a'),
    ).toBe(5);

    expect(
      (
        await getProposalCosts({
          proposals: [
            {
              id: 'b',
              proposalData: { budget: { amount: 100, currency: 'USD' } },
            },
          ],
          formSchema,
          voterCostField: 'budget',
          unit: USD,
        })
      ).get('b'),
    ).toBe(900);
  });

  it('treats the document as the source of truth once it is read', async () => {
    getDocuments.mockResolvedValue(
      new Map<string, ProposalDocumentContent>([
        ['zero', { type: 'json', fragments: { cost: fragment('0') } }],
        ['cleared', { type: 'json', fragments: {} }],
      ]),
    );

    const costs = await getProposalCosts({
      proposals: [
        { id: 'zero', proposalData: { cost: 3 } },
        { id: 'cleared', proposalData: { cost: 3 } },
      ],
      formSchema,
      voterCostField: 'cost',
      unit: DOTS,
    });

    expect([...costs]).toEqual([
      ['zero', 0],
      ['cleared', null],
    ]);
  });

  it('rejects the ballot when a document cost is filled in but not an amount', async () => {
    getDocuments.mockResolvedValue(
      new Map<string, ProposalDocumentContent>([
        ['a', { type: 'json', fragments: { budget: fragment('lots') } }],
      ]),
    );

    await expect(
      getProposalCosts({
        proposals: [
          {
            id: 'a',
            proposalData: {
              title: 'Community garden',
              budget: { amount: 100, currency: 'USD' },
            },
          },
        ],
        formSchema,
        voterCostField: 'budget',
        unit: USD,
      }),
    ).rejects.toMatchObject({
      name: 'UnpriceableCostError',
      message: expect.stringContaining(
        'The budget of "Community garden" is not a valid amount',
      ),
    });
  });

  it('rejects the ballot when a snapshot cost is filled in but not an amount', async () => {
    await expect(
      getProposalCosts({
        proposals: [{ id: 'a', proposalData: { cost: 'three' } }],
        formSchema,
        voterCostField: 'cost',
        unit: DOTS,
      }),
    ).rejects.toThrow('The cost of "a" is not a valid amount');
  });

  it('charges nothing for a blank cost', async () => {
    const costs = await getProposalCosts({
      proposals: [{ id: 'a', proposalData: { cost: '  ' } }],
      formSchema,
      voterCostField: 'cost',
      unit: DOTS,
    });

    expect(costs.get('a')).toBeNull();
  });

  it('rejects the ballot when a document cannot be read', async () => {
    getDocuments.mockResolvedValue(
      new Map<string, ProposalDocumentContent>([
        ['a', { type: 'unavailable' }],
      ]),
    );

    await expect(
      getProposalCosts({
        proposals: [
          {
            id: 'a',
            proposalData: { budget: { amount: 100, currency: 'USD' } },
          },
        ],
        formSchema,
        voterCostField: 'budget',
        unit: USD,
      }),
    ).rejects.toThrow('Could not read the current cost');
    expect(getDocuments).toHaveBeenCalledWith(expect.any(Array), {
      onFetchError: 'unavailable',
    });
  });

  it('stores pending edits of each document once before reading the costs', async () => {
    getDocuments.mockResolvedValue(
      new Map<string, ProposalDocumentContent>([
        ['a', { type: 'json', fragments: { cost: fragment('5') } }],
        ['b', { type: 'json', fragments: { cost: fragment('7') } }],
      ]),
    );

    const costs = await getProposalCosts({
      proposals: [
        { id: 'a', proposalData: { collaborationDocId: 'doc-a' } },
        { id: 'b', proposalData: { collaborationDocId: 'doc-a' } },
        { id: 'c', proposalData: { cost: 1 } },
      ],
      formSchema,
      voterCostField: 'cost',
      unit: DOTS,
    });

    expect(flush).toHaveBeenCalledExactlyOnceWith(['doc-a']);
    expect(flush).toHaveBeenCalledBefore(getDocuments);
    expect([...costs]).toEqual([
      ['a', 5],
      ['b', 7],
      ['c', 1],
    ]);
  });

  it('stores pending edits only of our documents, and still reads a TipTap document when that fails', async () => {
    getOwned.mockResolvedValue(new Set(['doc-ours']));
    flush.mockRejectedValue(new Error('flush failed'));
    getDocuments.mockResolvedValue(
      new Map<string, ProposalDocumentContent>([
        ['tiptap', { type: 'json', fragments: { cost: fragment('7') } }],
      ]),
    );

    const costs = await priceProposals({
      proposals: [
        { id: 'ours', proposalData: { collaborationDocId: 'doc-ours' } },
        { id: 'tiptap', proposalData: { collaborationDocId: 'doc-tiptap' } },
      ],
      formSchema,
      voterCostField: 'cost',
      unit: DOTS,
      unreadable: 'null',
    });

    expect(flush).toHaveBeenCalledExactlyOnceWith(['doc-ours']);
    expect(getDocuments).toHaveBeenCalledExactlyOnceWith(
      [
        {
          id: 'tiptap',
          proposalData: { collaborationDocId: 'doc-tiptap' },
          formSchema,
        },
      ],
      { onFetchError: 'unavailable' },
    );
    expect([...costs]).toEqual([
      ['ours', null],
      ['tiptap', 7],
    ]);
  });

  it('does not ask to store edits when no proposal has a document', async () => {
    await getProposalCosts({
      proposals: [{ id: 'a', proposalData: { cost: 1 } }],
      formSchema,
      voterCostField: 'cost',
      unit: DOTS,
    });

    expect(flush).not.toHaveBeenCalled();
  });

  it('rejects the ballot when pending edits cannot be stored', async () => {
    flush.mockRejectedValue(new Error('flush failed'));

    await expect(
      getProposalCosts({
        proposals: [
          {
            id: 'a',
            proposalData: {
              title: 'Community garden',
              collaborationDocId: 'doc-a',
              cost: 2,
            },
          },
        ],
        formSchema,
        voterCostField: 'cost',
        unit: DOTS,
      }),
    ).rejects.toThrow('Could not read the current cost of "Community garden"');
    expect(getDocuments).not.toHaveBeenCalled();
  });

  it('prices a document proposal as null when pending edits cannot be stored and unreadable is null', async () => {
    flush.mockRejectedValue(new Error('flush failed'));

    const costs = await priceProposals({
      proposals: [
        { id: 'a', proposalData: { collaborationDocId: 'doc-a', cost: 2 } },
        { id: 'b', proposalData: { cost: 3 } },
      ],
      formSchema,
      voterCostField: 'cost',
      unit: DOTS,
      unreadable: 'null',
    });

    expect([...costs]).toEqual([
      ['a', null],
      ['b', 3],
    ]);
  });

  it('does not charge a value stored in another currency', async () => {
    const costs = await getProposalCosts({
      proposals: [
        { id: 'a', proposalData: { budget: { amount: 300, currency: 'EUR' } } },
      ],
      formSchema,
      voterCostField: 'budget',
      unit: USD,
    });

    expect(costs.get('a')).toBeNull();
  });

  it('rejects a value in another currency when it must be priced', async () => {
    await expect(
      getProposalCosts({
        proposals: [
          {
            id: 'a',
            proposalData: {
              title: 'Garden',
              budget: { amount: 300, currency: 'EUR' },
            },
          },
        ],
        formSchema,
        voterCostField: 'budget',
        unit: USD,
        otherUnit: 'throw',
      }),
    ).rejects.toMatchObject({ field: 'budget', proposalTitle: 'Garden' });
  });
});
