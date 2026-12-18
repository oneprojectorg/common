import { describe, expect, it } from 'vitest';

import {
  getProjectHistoryEntries,
  getSafeWebsiteUrl,
  isAboutSectionShown,
  isFromScratch,
  isLocationSectionShown,
  isProjectTab,
  isStewardsSectionShown,
} from './projectPageSections';

const location = {
  placeId: 'place-1',
  address: '1 Main Street',
  lat: 1,
  lng: 2,
};

const PROCESS_INSTANCE_ID = '00000000-0000-4000-8000-000000000000';

describe('isLocationSectionShown', () => {
  it.each([
    [{ location: null, canEdit: true }, true],
    [{ location: null, canEdit: false }, false],
    [{ location, canEdit: false }, true],
    [{ location, canEdit: true }, true],
  ])('for %j is %j', (input, expected) => {
    expect(isLocationSectionShown(input)).toBe(expected);
  });
});

describe('isAboutSectionShown', () => {
  it.each([
    [{ hasContent: false, canEdit: true }, true],
    [{ hasContent: false, canEdit: false }, false],
    [{ hasContent: true, canEdit: false }, true],
  ])('for %j is %j', (input, expected) => {
    expect(isAboutSectionShown(input)).toBe(expected);
  });
});

describe('isStewardsSectionShown', () => {
  it.each([
    [{ stewardCount: 0, canEdit: true }, true],
    [{ stewardCount: 0, canEdit: false }, false],
    [{ stewardCount: 2, canEdit: false }, true],
  ])('for %j is %j', (input, expected) => {
    expect(isStewardsSectionShown(input)).toBe(expected);
  });
});

describe('isFromScratch', () => {
  it('is true when the project has no process', () => {
    expect(isFromScratch({ processInstanceId: null })).toBe(true);
  });

  it('is false when the project came from a process', () => {
    expect(isFromScratch({ processInstanceId: PROCESS_INSTANCE_ID })).toBe(
      false,
    );
  });
});

describe('getProjectHistoryEntries', () => {
  it('gives a project from scratch one created entry', () => {
    expect(
      getProjectHistoryEntries({
        createdAt: '2026-12-01T10:00:00.000Z',
        processInstanceId: null,
      }),
    ).toEqual([
      {
        id: 'created',
        createdAt: '2026-12-01T10:00:00.000Z',
        isFromScratch: true,
      },
    ]);
  });

  it('marks the created entry of a project from a process', () => {
    expect(
      getProjectHistoryEntries({
        createdAt: null,
        processInstanceId: PROCESS_INSTANCE_ID,
      }),
    ).toEqual([{ id: 'created', createdAt: null, isFromScratch: false }]);
  });
});

describe('getSafeWebsiteUrl', () => {
  it.each([
    ['https://example.org/work', 'https://example.org/work'],
    ['http://example.org', 'http://example.org/'],
    ['javascript:alert(1)', null],
    ['not a url', null],
    ['', null],
    [null, null],
  ])('maps %j to %j', (website, expected) => {
    expect(getSafeWebsiteUrl(website)).toBe(expected);
  });
});

describe('isProjectTab', () => {
  it.each([
    ['overview', true],
    ['followers', true],
    ['updates', false],
    [undefined, false],
  ])('accepts %j: %j', (value, expected) => {
    expect(isProjectTab(value)).toBe(expected);
  });
});
