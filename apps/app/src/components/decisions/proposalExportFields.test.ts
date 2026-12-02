import type { ProposalTemplateSchema } from '@op/common/client';
import { describe, expect, it } from 'vitest';

import {
  getChosenProposalExportFieldKeys,
  getListedProposalExportFields,
} from './proposalExportFields';

const template: ProposalTemplateSchema = {
  type: 'object',
  'x-field-order': ['title', 'summary', 'theme', 'location', 'score'],
  properties: {
    title: { type: 'string', title: 'Title', 'x-format': 'short-text' },
    summary: { type: 'string', title: 'Summary', 'x-format': 'long-text' },
    theme: {
      type: 'string',
      title: 'Theme',
      'x-format': 'dropdown',
      oneOf: [{ const: 'Parks', title: 'Parks' }],
    },
    location: { type: 'object', title: 'Location', 'x-format': 'location' },
    score: { type: 'number', title: 'Score', 'x-format': 'radio' },
  },
};

const FIXED_FIELDS = [
  { key: 'title', label: 'Title', locked: true, type: 'short_text' },
  {
    key: 'description',
    label: 'Description',
    locked: false,
    type: 'long_text',
  },
  { key: 'budget', label: 'Budget', locked: false, type: 'number' },
  { key: 'categories', label: 'Categories', locked: false, type: 'dropdown' },
  { key: 'address', label: 'Address', locked: false, type: 'location' },
  { key: 'status', label: 'Status', locked: false, type: 'setByCommon' },
  { key: 'submittedBy', label: 'Submitted By', locked: false, type: 'person' },
  {
    key: 'createdAt',
    label: 'Created At',
    locked: false,
    type: 'dateSetByCommon',
  },
];

describe('getListedProposalExportFields', () => {
  it('lists the shown fixed fields in file order, and no template field without a template', () => {
    expect(getListedProposalExportFields(undefined)).toEqual(FIXED_FIELDS);
  });

  it('adds each template field with the type its format names', () => {
    expect(getListedProposalExportFields(template)).toEqual([
      ...FIXED_FIELDS,
      {
        key: 'custom:summary',
        label: 'Summary',
        locked: false,
        type: 'long_text',
      },
      { key: 'custom:theme', label: 'Theme', locked: false, type: 'dropdown' },
      { key: 'custom:score', label: 'Score', locked: false },
    ]);
  });
});

describe('getChosenProposalExportFieldKeys', () => {
  const fields = getListedProposalExportFields(template);

  it('returns every listed key for all fields', () => {
    expect(
      getChosenProposalExportFieldKeys({
        fields,
        choice: 'all',
        chosenKeys: new Set(),
      }),
    ).toEqual(fields.map(({ key }) => key));
  });

  it('returns the locked and chosen keys in list order', () => {
    expect(
      getChosenProposalExportFieldKeys({
        fields,
        choice: 'chosen',
        chosenKeys: new Set(['custom:theme', 'budget']),
      }),
    ).toEqual(['title', 'budget', 'custom:theme']);
  });
});
