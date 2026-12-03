import { describe, expect, it } from 'vitest';

import { LOCATION_NOTE_DEFAULT_MAX_LENGTH } from './proposalDataSchema';
import {
  getLocationNoteMaxLength,
  templateCollectsLocation,
} from './templateLocation';
import type { ProposalTemplateSchema, XFormatPropertySchema } from './types';

describe('templateCollectsLocation', () => {
  it('returns true when a property has the location x-format', () => {
    const template: ProposalTemplateSchema = {
      type: 'object',
      properties: {
        title: { type: 'string', 'x-format': 'short-text' },
        where: { type: 'object', 'x-format': 'location' },
      },
    };

    expect(templateCollectsLocation(template)).toBe(true);
  });

  it('returns false when no property collects a location', () => {
    const template: ProposalTemplateSchema = {
      type: 'object',
      properties: {
        title: { type: 'string', 'x-format': 'short-text' },
        budget: { type: 'object', 'x-format': 'money' },
      },
    };

    expect(templateCollectsLocation(template)).toBe(false);
  });

  it('returns false for null/empty templates', () => {
    expect(templateCollectsLocation(null)).toBe(false);
    expect(templateCollectsLocation(undefined)).toBe(false);
    expect(templateCollectsLocation({ type: 'object' })).toBe(false);
  });
});

describe('getLocationNoteMaxLength', () => {
  const withNote = (
    note?: XFormatPropertySchema['properties'],
  ): XFormatPropertySchema => ({
    type: 'object',
    'x-format': 'location',
    properties: { lat: { type: 'number' }, lng: { type: 'number' }, ...note },
  });

  it('returns undefined when the location field has no note property', () => {
    expect(getLocationNoteMaxLength(withNote())).toBeUndefined();
  });

  it('returns the default when the note sets no maxLength', () => {
    expect(
      getLocationNoteMaxLength(withNote({ note: { type: 'string' } })),
    ).toBe(LOCATION_NOTE_DEFAULT_MAX_LENGTH);
  });

  it('returns the maxLength the note sets', () => {
    expect(
      getLocationNoteMaxLength(
        withNote({ note: { type: 'string', maxLength: 200 } }),
      ),
    ).toBe(200);
  });

  it('returns undefined when the note is a boolean schema or not a string', () => {
    expect(getLocationNoteMaxLength(withNote({ note: true }))).toBeUndefined();
    expect(
      getLocationNoteMaxLength(withNote({ note: { type: 'number' } })),
    ).toBeUndefined();
  });
});
