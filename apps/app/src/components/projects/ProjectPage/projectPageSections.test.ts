import { describe, expect, it } from 'vitest';

import { editableProject } from './projectFixture';
import {
  getSafeWebsiteUrl,
  getUpdateAuthors,
  isAboutSectionShown,
  isFromScratch,
  isLocationSectionShown,
  isProjectTab,
  getVisiblePendingStewards,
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

describe('getVisiblePendingStewards', () => {
  const asked = { id: 'asked' };
  const other = { id: 'other' };
  const pendingSteward = ({ id }: { id: string }) => ({
    id,
    name: id,
    slug: id,
    type: 'org',
    bio: null,
    avatarImage: null,
    acceptedAt: null,
  });
  const pending = [pendingSteward(asked), pendingSteward(other)];

  it('shows every ask to a project Admin', () => {
    expect(
      getVisiblePendingStewards({
        pending,
        canEdit: true,
        answerableStewardProfileIds: [],
      }).map(({ id }) => id),
    ).toEqual(['asked', 'other']);
  });

  it('shows another viewer only the asks they may answer', () => {
    expect(
      getVisiblePendingStewards({
        pending,
        canEdit: false,
        answerableStewardProfileIds: ['asked'],
      }).map(({ id }) => id),
    ).toEqual(['asked']);
  });

  it('shows no ask to a viewer who may answer none', () => {
    expect(
      getVisiblePendingStewards({
        pending,
        canEdit: false,
        answerableStewardProfileIds: [],
      }),
    ).toEqual([]);
  });
});

describe('getUpdateAuthors', () => {
  const [gardenClub] = editableProject.stewards;

  it('returns the stewards the viewer may post as, and none for a participant', () => {
    expect(getUpdateAuthors(editableProject)).toEqual([gardenClub]);
    expect(
      getUpdateAuthors({ ...editableProject, updateAuthorProfileIds: [] }),
    ).toEqual([]);
  });
});
