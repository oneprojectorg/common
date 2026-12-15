import { describe, expect, it } from 'vitest';

import type { ProposalTemplateSchema } from '../types';
import {
  getProposalFieldIssues,
  isProposalFormValid,
} from './proposalFormValidity';

const title = { type: 'string', title: 'Title', 'x-format': 'short-text' };
const summary = { type: 'string', title: 'Summary', 'x-format': 'long-text' };
const options = (...values: string[]) =>
  values.map((value) => ({ const: value, title: value }));

const valid: ProposalTemplateSchema = {
  type: 'object',
  required: ['title'],
  properties: { title, summary },
};

describe('isProposalFormValid', () => {
  it('accepts a required title and one other question', () => {
    expect(isProposalFormValid(valid)).toBe(true);
  });

  it('refuses no form at all', () => {
    expect(isProposalFormValid(null)).toBe(false);
    expect(isProposalFormValid(undefined)).toBe(false);
  });

  it('refuses a form whose title is missing or optional', () => {
    expect(isProposalFormValid({ ...valid, properties: { summary } })).toBe(
      false,
    );
    expect(isProposalFormValid({ ...valid, required: [] })).toBe(false);
  });

  it('refuses a form with only the title', () => {
    expect(isProposalFormValid({ ...valid, properties: { title } })).toBe(
      false,
    );
  });

  it('ignores the locked category field, which the editor cannot fix', () => {
    const category = {
      type: 'string',
      title: 'Category',
      'x-format': 'dropdown',
      oneOf: options('Parks'),
    };

    expect(
      isProposalFormValid({
        ...valid,
        properties: { title, summary, category },
      }),
    ).toBe(true);
  });

  it('refuses a form with a field the editor flags', () => {
    expect(
      isProposalFormValid({
        ...valid,
        properties: { title, summary: { ...summary, title: '  ' } },
      }),
    ).toBe(false);
  });
});

describe('getProposalFieldIssues', () => {
  it('flags a field with no label', () => {
    expect(getProposalFieldIssues({ ...summary, title: '' })).toEqual([
      'labelRequired',
    ]);
  });

  it('flags a dropdown with fewer than two options or a blank one', () => {
    const dropdown = { type: 'string', title: 'Pick', 'x-format': 'dropdown' };

    expect(
      getProposalFieldIssues({ ...dropdown, oneOf: options('One') }),
    ).toEqual(['optionsMinimum']);
    expect(
      getProposalFieldIssues({ ...dropdown, oneOf: options('One', ' ') }),
    ).toEqual(['optionsEmpty']);
    expect(
      getProposalFieldIssues({ ...dropdown, oneOf: options('One', 'Two') }),
    ).toEqual([]);
  });

  it('leaves fields the editor does not edit alone', () => {
    expect(
      getProposalFieldIssues({ type: 'number', 'x-format': 'money' }),
    ).toEqual([]);
    expect(getProposalFieldIssues(undefined)).toEqual([]);
  });
});
