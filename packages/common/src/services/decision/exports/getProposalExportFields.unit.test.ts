import { describe, expect, it } from 'vitest';

import type { ProposalTemplateSchema } from '../types';
import { getProposalExportFields } from './getProposalExportFields';

const fixedFields = [
  ['proposalId', 'Proposal ID'],
  ['code', 'Code'],
  ['title', 'Title'],
  ['description', 'Description'],
  ['budget', 'Budget'],
  ['currency', 'Currency'],
  ['categories', 'Categories'],
  ['address', 'Address'],
  ['latitude', 'Latitude'],
  ['longitude', 'Longitude'],
  ['status', 'Status'],
  ['submittedBy', 'Submitted By'],
  ['profileId', 'Profile ID'],
  ['likes', 'Likes'],
  ['comments', 'Comments'],
  ['followers', 'Followers'],
  ['createdAt', 'Created At'],
  ['updatedAt', 'Updated At'],
];

const linkFields = [
  ['proposalLink', 'Proposal Link'],
  ['contributingProposalLinks', 'Contributing Proposal Links'],
];

const template: ProposalTemplateSchema = {
  type: 'object',
  properties: {
    title: {
      type: 'string',
      title: 'Proposal title',
      'x-format': 'short-text',
    },
    budget: { type: 'object', title: 'Budget', 'x-format': 'money' },
    location: { type: 'object', title: 'Where', 'x-format': 'location' },
    summary: {
      type: 'string',
      title: 'Proposal summary',
      'x-format': 'long-text',
    },
    heading: { type: 'string', title: 'Title', 'x-format': 'short-text' },
    impact: { type: 'string', title: 'Impact', 'x-format': 'long-text' },
  },
  'x-field-order': ['title', 'budget', 'impact', 'location', 'summary'],
};

const toKeyAndLabel = ({ key, label }: { key: string; label: string }) => [
  key,
  label,
];

describe('getProposalExportFields', () => {
  it('lists the fixed fields, then the template fields in template order, then the links', () => {
    expect(getProposalExportFields(template).map(toKeyAndLabel)).toEqual([
      ...fixedFields,
      ['custom:impact', 'Impact'],
      ['custom:summary', 'Proposal summary'],
      ['custom:heading', 'Title (heading)'],
      ...linkFields,
    ]);
  });

  it('lists the fixed fields and the links for a proposal without a template', () => {
    expect(getProposalExportFields(null).map(toKeyAndLabel)).toEqual([
      ...fixedFields,
      ...linkFields,
    ]);
  });

  it('keys a template field named like a fixed field apart from the fixed field', () => {
    const fields = getProposalExportFields({
      type: 'object',
      properties: {
        code: { type: 'string', title: 'Code', 'x-format': 'short-text' },
      },
    });

    expect(
      fields.filter(({ key }) => key === 'code' || key === 'custom:code'),
    ).toEqual([
      { key: 'code', label: 'Code', locked: false },
      { key: 'custom:code', label: 'Code (code)', locked: false },
    ]);
  });

  it('locks only Proposal ID and Title', () => {
    expect(
      getProposalExportFields(template)
        .filter(({ locked }) => locked)
        .map(({ key }) => key),
    ).toEqual(['proposalId', 'title']);
  });
});
