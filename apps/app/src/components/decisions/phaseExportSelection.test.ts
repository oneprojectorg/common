import {
  type ProposalTemplateSchema,
  getProposalExportFields,
} from '@op/common/client';
import { describe, expect, it } from 'vitest';

import {
  DEFAULT_PHASE_EXPORT_SELECTION,
  DEFAULT_REVIEW_PHASE_EXPORT_SELECTION,
  getPhaseExportInput,
  getReviewPhaseExportInput,
} from './phaseExportSelection';

const proposalTemplate: ProposalTemplateSchema = {
  type: 'object',
  'x-field-order': ['title', 'impact'],
  properties: {
    title: { type: 'string', title: 'Title', 'x-format': 'short-text' },
    impact: { type: 'string', title: 'Impact', 'x-format': 'long-text' },
  },
};

const allFieldKeys = getProposalExportFields(proposalTemplate).map(
  ({ key }) => key,
);

describe('getPhaseExportInput', () => {
  it('sends every field the file can hold by default', () => {
    expect(
      getPhaseExportInput({
        selection: DEFAULT_PHASE_EXPORT_SELECTION,
        proposalTemplate,
      }),
    ).toEqual({ proposalFields: allFieldKeys });
    expect(allFieldKeys).toEqual(
      expect.arrayContaining([
        'code',
        'likes',
        'proposalLink',
        'custom:impact',
      ]),
    );
  });

  it('sends the chosen fields in list order, with the locked title', () => {
    expect(
      getPhaseExportInput({
        selection: {
          proposalFieldsChoice: 'chosen',
          chosenProposalFieldKeys: new Set(['custom:impact', 'budget', 'gone']),
        },
        proposalTemplate,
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
        proposalTemplate,
      }),
    ).toEqual({ proposalFields: allFieldKeys, includeReviews: true });
  });

  it('asks for no review rows and no review answers when the reviews are unchecked', () => {
    const input = getReviewPhaseExportInput({
      selection: {
        ...DEFAULT_REVIEW_PHASE_EXPORT_SELECTION,
        includeReviews: false,
        proposalFieldsChoice: 'chosen',
      },
      proposalTemplate,
    });

    expect(input).toEqual({
      proposalFields: ['title', 'description'],
      reviewFields: [],
    });
    expect(input).not.toHaveProperty('includeReviews');
  });
});
