import { describe, expect, it } from 'vitest';

import {
  DEFAULT_PHASE_EXPORT_SELECTION,
  DEFAULT_REVIEW_PHASE_EXPORT_SELECTION,
  getPhaseExportInput,
  getReviewPhaseExportInput,
} from './phaseExportSelection';
import type { ListedProposalExportField } from './proposalExportFields';

const proposalFields: ListedProposalExportField[] = [
  { key: 'title', label: 'Title', locked: true, type: 'short_text' },
  { key: 'description', label: 'Description', locked: false },
  { key: 'budget', label: 'Budget', locked: false },
  { key: 'custom:impact', label: 'Impact', locked: false },
];

describe('getPhaseExportInput', () => {
  it('sends every listed field by default', () => {
    expect(
      getPhaseExportInput({
        selection: DEFAULT_PHASE_EXPORT_SELECTION,
        proposalFields,
      }),
    ).toEqual({
      proposalFields: [
        'title',
        'description',
        'budget',
        'currency',
        'custom:impact',
      ],
    });
  });

  it('sends the chosen fields in list order, with the locked title', () => {
    expect(
      getPhaseExportInput({
        selection: {
          proposalFieldsChoice: 'chosen',
          chosenProposalFieldKeys: new Set(['custom:impact', 'budget', 'gone']),
        },
        proposalFields,
      }),
    ).toEqual({
      proposalFields: ['title', 'budget', 'currency', 'custom:impact'],
    });
  });
});

describe('getReviewPhaseExportInput', () => {
  it('asks for reviews by default', () => {
    expect(
      getReviewPhaseExportInput({
        selection: DEFAULT_REVIEW_PHASE_EXPORT_SELECTION,
        proposalFields,
      }),
    ).toEqual({
      proposalFields: [
        'title',
        'description',
        'budget',
        'currency',
        'custom:impact',
      ],
      includeReviews: true,
    });
  });

  it('leaves the reviews out when they are unchecked', () => {
    const input = getReviewPhaseExportInput({
      selection: {
        ...DEFAULT_REVIEW_PHASE_EXPORT_SELECTION,
        includeReviews: false,
        proposalFieldsChoice: 'chosen',
      },
      proposalFields,
    });

    expect(input).toEqual({ proposalFields: ['title', 'description'] });
    expect(input).not.toHaveProperty('includeReviews');
  });
});
