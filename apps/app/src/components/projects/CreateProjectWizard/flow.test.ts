import { describe, expect, it } from 'vitest';

import {
  getCreateProjectValues,
  getDetailsErrors,
  getInitialState,
  isNameMissing,
  progressPercent,
  wizardReducer,
} from './flow';

const INITIAL_STATE = getInitialState({ stewardProfileId: 'organization-1' });
const details = INITIAL_STATE.details;

describe('wizardReducer', () => {
  it('continues from scratch to the details step', () => {
    const chosen = wizardReducer(INITIAL_STATE, {
      type: 'chooseSource',
      source: 'scratch',
    });

    expect(wizardReducer(chosen, { type: 'next' }).screen).toBe('details');
  });

  it('stays on step 1 for a selected proposal', () => {
    const chosen = wizardReducer(INITIAL_STATE, {
      type: 'chooseSource',
      source: 'proposal',
    });

    expect(wizardReducer(chosen, { type: 'next' }).screen).toBe('source');
  });

  it('keeps typed values when the person goes back', () => {
    const edited = wizardReducer(
      { ...INITIAL_STATE, screen: 'details', source: 'scratch' },
      { type: 'editDetails', patch: { name: 'Garden' } },
    );
    const back = wizardReducer(edited, { type: 'back' });

    expect(back.screen).toBe('source');
    expect(back.details.name).toBe('Garden');
  });

  it('starts with the given steward and changes it', () => {
    expect(INITIAL_STATE.details.stewardProfileId).toBe('organization-1');

    const changed = wizardReducer(INITIAL_STATE, {
      type: 'editDetails',
      patch: { stewardProfileId: 'organization-2' },
    });

    expect(changed.details.stewardProfileId).toBe('organization-2');
  });
});

describe('progressPercent', () => {
  it('shows half on step 1 and all on step 2', () => {
    expect(progressPercent('source')).toBe(50);
    expect(progressPercent('details')).toBe(100);
  });
});

describe('isNameMissing', () => {
  it('treats a name of only spaces as missing', () => {
    expect(isNameMissing({ ...details, name: '   ' })).toBe(true);
    expect(isNameMissing({ ...details, name: 'Garden' })).toBe(false);
  });
});

describe('getDetailsErrors', () => {
  it('rejects a link that is not a web address', () => {
    expect(
      getDetailsErrors({ ...details, name: 'Garden', website: 'example.org' }),
    ).toEqual({ website: 'websiteInvalid' });
    expect(
      getDetailsErrors({
        ...details,
        name: 'Garden',
        website: 'ftp://example.org',
      }),
    ).toEqual({ website: 'websiteInvalid' });
  });

  it('accepts an empty link and an https link', () => {
    expect(getDetailsErrors({ ...details, name: 'Garden' })).toEqual({});
    expect(
      getDetailsErrors({
        ...details,
        name: 'Garden',
        website: 'https://example.org',
      }),
    ).toEqual({});
  });
});

describe('getCreateProjectValues', () => {
  it('trims text and leaves out empty optional values', () => {
    expect(
      getCreateProjectValues({
        ...details,
        name: '  Garden ',
        description: '  ',
        website: ' https://example.org ',
      }),
    ).toEqual({
      stewardProfileIds: ['organization-1'],
      name: 'Garden',
      description: undefined,
      website: 'https://example.org',
      location: undefined,
      coverFile: undefined,
    });
  });
});
