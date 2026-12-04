import { describe, expect, it } from 'vitest';

import {
  getShownPickState,
  setShownPicked,
  togglePicked,
} from './exportPickSelection';

describe('getShownPickState', () => {
  it('reads none, some or all from the shown proposals only', () => {
    const pickedIds = new Set(['hidden', 'a']);

    expect(getShownPickState({ shownIds: ['b', 'c'], pickedIds })).toBe('none');
    expect(getShownPickState({ shownIds: ['a', 'b'], pickedIds })).toBe('some');
    expect(getShownPickState({ shownIds: ['a'], pickedIds })).toBe('all');
  });

  it('reads none when nothing is shown', () => {
    expect(getShownPickState({ shownIds: [], pickedIds: new Set(['a']) })).toBe(
      'none',
    );
  });
});

describe('setShownPicked', () => {
  it('adds the shown proposals and keeps the hidden picks', () => {
    const next = setShownPicked({
      shownIds: ['a', 'b'],
      pickedIds: new Set(['hidden', 'a']),
      isPicked: true,
    });

    expect([...next].sort()).toEqual(['a', 'b', 'hidden']);
  });

  it('removes only the shown proposals', () => {
    const next = setShownPicked({
      shownIds: ['a', 'b'],
      pickedIds: new Set(['hidden', 'a', 'b']),
      isPicked: false,
    });

    expect([...next]).toEqual(['hidden']);
  });
});

describe('togglePicked', () => {
  it('picks an unpicked proposal and unpicks a picked one', () => {
    const picked = togglePicked({ id: 'a', pickedIds: new Set(['b']) });
    const unpicked = togglePicked({ id: 'b', pickedIds: picked });

    expect([...picked].sort()).toEqual(['a', 'b']);
    expect([...unpicked]).toEqual(['a']);
  });
});
