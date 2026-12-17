import { describe, expect, it } from 'vitest';

import type { FormJsonSchema } from '../types';
import { getFormSchemaFilterFields } from './getFormSchemaFilterFields';

const formSchema: FormJsonSchema = {
  type: 'object',
  'x-field-order': ['feasible', 'impact', 'themes', 'notes', 'fit'],
  properties: {
    notes: { type: 'string', title: 'Notes', 'x-format': 'long-text' },
    fit: {
      type: 'string',
      title: 'Fit',
      'x-format': 'dropdown',
      oneOf: [
        { const: 'a1b2', title: 'Strong' },
        { const: 'c3d4', title: 'Weak' },
      ],
    },
    impact: {
      type: 'integer',
      title: 'Impact',
      'x-format': 'dropdown',
      minimum: 1,
      maximum: 3,
      oneOf: [
        { const: 1, title: '' },
        { const: 2, title: '' },
        { const: 3, title: 'High' },
      ],
    },
    themes: {
      type: 'array',
      title: 'Themes',
      'x-format': 'dropdown',
      items: {
        type: 'string',
        oneOf: [
          { const: 'water', title: 'Water' },
          { const: 'food', title: 'Food' },
        ],
      },
    },
    feasible: {
      type: 'string',
      title: 'Feasible',
      'x-format': 'dropdown',
      oneOf: [
        { const: 'yes', title: 'Yes' },
        { const: 'no', title: 'No' },
      ],
    },
    __overall_recommendation: {
      type: 'string',
      title: 'Overall recommendation',
      'x-format': 'dropdown',
      oneOf: [
        { const: 'yes', title: 'Yes' },
        { const: 'maybe', title: 'Maybe' },
        { const: 'no', title: 'No' },
      ],
    },
  },
};

describe('getFormSchemaFilterFields', () => {
  it('returns one field for each choice property, in form order, then the unordered properties', () => {
    expect(
      getFormSchemaFilterFields(formSchema).map((field) => field.key),
    ).toEqual([
      'feasible',
      'impact',
      'themes',
      'fit',
      '__overall_recommendation',
    ]);
  });

  it('keeps the JSON type of each option value and labels an untitled option with its value', () => {
    const impact = getFormSchemaFilterFields(formSchema).find(
      (field) => field.key === 'impact',
    );

    expect(impact).toEqual({
      key: 'impact',
      title: 'Impact',
      multiple: false,
      options: [
        { value: 1, label: '1' },
        { value: 2, label: '2' },
        { value: 3, label: 'High' },
      ],
    });
  });

  it('reads the options of a multiple choice property from its items', () => {
    const themes = getFormSchemaFilterFields(formSchema).find(
      (field) => field.key === 'themes',
    );

    expect(themes).toEqual({
      key: 'themes',
      title: 'Themes',
      multiple: true,
      options: [
        { value: 'water', label: 'Water' },
        { value: 'food', label: 'Food' },
      ],
    });
  });

  it('titles a field with its key when the property has no title, and drops a repeated option', () => {
    expect(
      getFormSchemaFilterFields({
        type: 'object',
        properties: {
          choice: {
            type: ['string', 'null'],
            oneOf: [
              { const: 'a', title: 'A' },
              { const: 'a', title: 'A again' },
              { const: true, title: 'Not a choice value' },
            ],
          },
        },
      }),
    ).toEqual([
      {
        key: 'choice',
        title: 'choice',
        multiple: false,
        options: [{ value: 'a', label: 'A' }],
      },
    ]);
  });

  it('returns no fields for a form without choice properties', () => {
    expect(
      getFormSchemaFilterFields({
        type: 'object',
        properties: { notes: { type: 'string' } },
      }),
    ).toEqual([]);
  });
});
