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
    [{ value: 'Two\nlines', currentName: 'Old name' }, 'Two lines'],
    [{ value: 'Two\r\n\nlines', currentName: 'Old name' }, 'Two lines'],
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
});

describe('getProjectRemoveItem', () => {
  it.each([
    [false, 'remove'],
    [true, 'archive'],
    ['unknown' as const, 'unavailable'],
  ])('for updates %j is %j', (hasUpdates, expected) => {
    expect(getProjectRemoveItem(hasUpdates)).toBe(expected);
  });
});

describe('getTitleKeyAction', () => {
  it.each([
    [{ key: 'Enter', isComposing: false, keyCode: 13 }, 'done'],
    [{ key: 'Escape', isComposing: false, keyCode: 27 }, 'cancel'],
    [{ key: 'a', isComposing: false, keyCode: 65 }, null],
    [{ key: 'Enter', isComposing: true, keyCode: 13 }, null],
    [{ key: 'Enter', isComposing: false, keyCode: 229 }, null],
  ])('for %j is %j', (input, expected) => {
    expect(getTitleKeyAction(input)).toBe(expected);
  });
});
