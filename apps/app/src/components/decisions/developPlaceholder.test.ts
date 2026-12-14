import { describe, expect, it } from 'vitest';

import { getDevelopNoun } from './developPlaceholder';

describe('getDevelopNoun', () => {
  it.each([
    ['pb', 'proposal'],
    ['grant', 'application'],
    ['other', 'submission'],
    [null, 'submission'],
  ] as const)('names what a %s Development phase produces %s', (type, noun) => {
    expect(getDevelopNoun(type)).toBe(noun);
  });
});
