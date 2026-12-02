import type { ProposalTemplateSchema } from '@op/common/client';
import { describe, expect, it } from 'vitest';

import {
  getChosenProposalExportFieldKeys,
  getExportedProposalFieldKeys,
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
  it('returns the locked and chosen keys in list order', () => {
    expect(
      getChosenProposalExportFieldKeys({
        fields: getListedProposalExportFields(template),
        chosenKeys: new Set(['custom:theme', 'budget', 'custom:removed']),
      }),
    ).toEqual(['title', 'budget', 'custom:theme']);
  });
});

describe('getExportedProposalFieldKeys', () => {
  it('sends every field the file can hold for all fields, the unlisted ones included', () => {
    expect(
      getExportedProposalFieldKeys({
        proposalTemplate: template,
        choice: 'all',
        chosenKeys: new Set(['title']),
      }),
    ).toEqual([
      'proposalId',
      'code',
      'title',
      'description',
      'budget',
      'currency',
      'categories',
      'address',
      'latitude',
      'longitude',
      'status',
      'submittedBy',
      'profileId',
      'likes',
      'comments',
      'followers',
      'createdAt',
      'updatedAt',
      'custom:summary',
      'custom:theme',
      'custom:score',
      'proposalLink',
      'contributingProposalLinks',
    ]);
  });

  it('sends Proposal ID, Title and the chosen listed fields for chosen fields', () => {
    expect(
      getExportedProposalFieldKeys({
        proposalTemplate: template,
        choice: 'chosen',
        chosenKeys: new Set(['custom:theme', 'likes']),
      }),
    ).toEqual(['proposalId', 'title', 'custom:theme']);
  });

  it('sends the currency with the budget and the coordinates with the address, and none without their field', () => {
    expect(
      getExportedProposalFieldKeys({
        proposalTemplate: template,
        choice: 'chosen',
        chosenKeys: new Set(['address', 'budget']),
      }),
    ).toEqual([
      'title',
      'budget',
      'currency',
      'address',
      'latitude',
      'longitude',
    ]);
    expect(
      getExportedProposalFieldKeys({
        proposalTemplate: template,
        choice: 'chosen',
        chosenKeys: new Set(['description']),
      }),
    ).toEqual(['title', 'description']);
  });
});
