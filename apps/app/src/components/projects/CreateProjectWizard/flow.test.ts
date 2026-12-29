import { describe, expect, it } from 'vitest';

import {
  getAvailableStewardProfileIds,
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

  it('continues from a selected proposal to the "Which proposal?" step, and back', () => {
    const chosen = wizardReducer(INITIAL_STATE, {
      type: 'chooseSource',
      source: 'proposal',
    });
    const next = wizardReducer(chosen, { type: 'next' });

    expect(next.screen).toBe('proposal');
    expect(wizardReducer(next, { type: 'next' }).screen).toBe('proposal');
    expect(wizardReducer(next, { type: 'back' }).screen).toBe('source');
  });

  it('stays on step 1 until a source is chosen', () => {
    expect(wizardReducer(INITIAL_STATE, { type: 'next' }).screen).toBe(
      'source',
    );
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

  it('starts with the given steward and adds another', () => {
    expect(INITIAL_STATE.details.stewardProfileIds).toEqual(['organization-1']);

    const changed = wizardReducer(INITIAL_STATE, {
      type: 'editDetails',
      patch: { stewardProfileIds: ['organization-1', 'organization-2'] },
    });

    expect(changed.details.stewardProfileIds).toEqual([
      'organization-1',
      'organization-2',
    ]);
  });
});

describe('getAvailableStewardProfileIds', () => {
  const stewards = [{ id: 'organization-1' }, { id: 'organization-2' }];

  it('keeps the chosen stewards the person may still create in', () => {
    expect(
      getAvailableStewardProfileIds({
        stewards,
        stewardProfileIds: ['organization-2', 'gone', 'organization-1'],
        defaultStewardProfileId: 'organization-1',
      }),
    ).toEqual(['organization-2', 'organization-1']);
  });

  it('falls back to the default when no chosen steward is left', () => {
    expect(
      getAvailableStewardProfileIds({
        stewards,
        stewardProfileIds: ['gone'],
        defaultStewardProfileId: 'organization-1',
      }),
    ).toEqual(['organization-1']);
  });
});

describe('progressPercent', () => {
  it('shows a third on step 1 until from scratch is picked, then half, and all on step 2', () => {
    expect(progressPercent(INITIAL_STATE)).toBe(33);
    expect(
      progressPercent(
        wizardReducer(INITIAL_STATE, {
          type: 'chooseSource',
          source: 'scratch',
        }),
      ),
    ).toBe(50);
    expect(
      progressPercent({
        ...INITIAL_STATE,
        screen: 'details',
        source: 'scratch',
      }),
    ).toBe(100);
  });

  it('counts three steps for a proposal picked in the wizard', () => {
    const prefill = { name: 'Crossing', description: '', location: null };
    const picker = getInitialState({
      stewardProfileId: 'organization-1',
      hasPickedProposal: true,
    });
    const pickedDetails = getInitialState({
      stewardProfileId: 'organization-1',
      prefill,
      hasPickedProposal: true,
    });

    expect(picker).toMatchObject({ screen: 'proposal', source: 'proposal' });
    expect(progressPercent(picker)).toBe(67);
    expect(pickedDetails).toMatchObject({
      entry: 'source',
      screen: 'details',
      areDetailsOpen: false,
    });
    expect(progressPercent(pickedDetails)).toBe(100);
    expect(
      progressPercent(
        wizardReducer(INITIAL_STATE, {
          type: 'chooseSource',
          source: 'proposal',
        }),
      ),
    ).toBe(33);
  });

  it('shows all on the one screen of a selected proposal', () => {
    const fromProposal = getInitialState({
      stewardProfileId: 'organization-1',
      prefill: { name: 'Crossing', description: 'Paint it.', location: null },
    });

    expect(fromProposal).toMatchObject({
      screen: 'details',
      source: 'proposal',
      details: { name: 'Crossing', description: 'Paint it.' },
      areDetailsOpen: false,
    });
    expect(progressPercent(fromProposal)).toBe(100);
    expect(
      wizardReducer(fromProposal, { type: 'openDetails' }).areDetailsOpen,
    ).toBe(true);
  });

  it('opens the details as fields from scratch', () => {
    expect(INITIAL_STATE.areDetailsOpen).toBe(true);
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
      askedStewardProfileIds: [],
      name: 'Garden',
      description: undefined,
      website: 'https://example.org',
      location: undefined,
      coverFile: undefined,
      updateCadence: { kind: 'interval', months: 3 },
    });
  });
});
