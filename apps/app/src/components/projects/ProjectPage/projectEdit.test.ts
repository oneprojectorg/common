import { describe, expect, it } from 'vitest';

import {
  getAboutUpdate,
  getProjectRemoveItem,
  getRenamedName,
  getTitleKeyAction,
} from './projectEdit';

const project = {
  description: 'What gets done',
  website: 'https://example.org/',
};

describe('getRenamedName', () => {
  it.each([
    [{ value: 'New name', currentName: 'Old name' }, 'New name'],
    [{ value: '  New name  ', currentName: 'Old name' }, 'New name'],
    [{ value: '', currentName: 'Old name' }, undefined],
    [{ value: '   ', currentName: 'Old name' }, undefined],
    [{ value: 'Old name', currentName: 'Old name' }, undefined],
  ])('for %j is %j', (input, expected) => {
    expect(getRenamedName(input)).toBe(expected);
  });
});

describe('getAboutUpdate', () => {
  it('maps an empty description and an empty link to null', () => {
    expect(getAboutUpdate({ description: '  ', website: '', project })).toEqual(
      { ok: true, changes: { description: null, website: null } },
    );
  });

  it('leaves out the fields that did not change', () => {
    expect(
      getAboutUpdate({
        description: 'What gets done',
        website: 'https://example.org/new',
        project,
      }),
    ).toEqual({ ok: true, changes: { website: 'https://example.org/new' } });
  });

  it('gives no change when nothing changed', () => {
    expect(
      getAboutUpdate({
        description: 'What gets done',
        website: 'https://example.org/',
        project,
      }),
    ).toEqual({ ok: true, changes: {} });
  });

  it('rejects a link that is not an http(s) URL', () => {
    expect(
      getAboutUpdate({
        description: 'What gets done',
        website: 'javascript:alert(1)',
        project,
      }),
    ).toEqual({ ok: false, errors: { website: 'linkInvalid' } });
  });

  it('rejects a description over the limit', () => {
    expect(
      getAboutUpdate({
        description: 'a'.repeat(5001),
        website: '',
        project,
      }),
    ).toEqual({ ok: false, errors: { description: 'descriptionTooLong' } });
  });
});

describe('getProjectRemoveItem', () => {
  it.each([
    [{ canDelete: false, hasUpdates: false }, null],
    [{ canDelete: true, hasUpdates: false }, 'remove'],
    [{ canDelete: true, hasUpdates: true }, 'archive'],
    [{ canDelete: true, hasUpdates: 'unknown' as const }, 'remove'],
  ])('for %j is %j', (input, expected) => {
    expect(getProjectRemoveItem(input)).toBe(expected);
  });
});

describe('getTitleKeyAction', () => {
  it.each([
    ['Enter', 'done'],
    ['Escape', 'cancel'],
    ['a', null],
  ])('maps %j to %j', (key, expected) => {
    expect(getTitleKeyAction(key)).toBe(expected);
  });
});
